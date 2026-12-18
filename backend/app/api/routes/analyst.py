from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import get_authorized_investigation, query_authorized_investigations, require_roles
from app.models.analysis import (
    AnalysisJob,
    AnalysisResult,
    Community,
    Entity,
    EntityMatch,
    EntityMention,
    NetworkMetric,
    Relationship,
    SuspiciousPattern,
)
from app.models.auth import Role, User
from app.models.investigation import (
    Investigation,
    InvestigationAssignment,
    SourceRecord,
    UploadedDataset,
)
from app.schemas.analysis import (
    AnalysisResultSubmitRequest,
    EntityMatchOut,
    EntityMatchResolveRequest,
    EntityOut,
    EntityUpdateRequest,
    PatternReviewRequest,
    RelationshipOut,
    RelationshipVerifyRequest,
)
from app.services.audit import log_audit
from app.services.graph_analyzer import (
    build_investigation_graph,
    compute_and_store_network_analysis,
    compute_shortest_path,
    detect_and_store_suspicious_patterns,
)
from app.services.nlp_extractor import extract_entities_and_relationships
from app.services.notifications import create_notification
from app.services.pipeline import preprocess_single_dataset


router = APIRouter(tags=["Analyst & Network Intelligence"])


@router.get("/analyst/dashboard")
def analyst_dashboard(
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    invs = query_authorized_investigations(db, current_user).all()
    inv_ids = [i.id for i in invs]

    if not inv_ids:
        return {
            "stats": {
                "assigned_investigations": 0,
                "processed_records": 0,
                "extracted_entities": 0,
                "identified_relationships": 0,
                "generated_graphs": 0,
                "analysis_tasks": 0,
            },
            "charts": {"entity_distribution": [], "relationship_distribution": []},
            "recent_results": [],
            "recent_jobs": [],
        }

    processed_records = db.query(SourceRecord).filter(SourceRecord.investigation_id.in_(inv_ids)).count()
    entities = (
        db.query(Entity)
        .filter(Entity.investigation_id.in_(inv_ids), Entity.verification_status.notin_(["rejected", "merged"]))
        .all()
    )
    relationships = (
        db.query(Relationship)
        .filter(Relationship.investigation_id.in_(inv_ids), Relationship.verification_status != "rejected")
        .all()
    )
    jobs = (
        db.query(AnalysisJob)
        .filter(AnalysisJob.investigation_id.in_(inv_ids))
        .order_by(AnalysisJob.created_at.desc())
        .all()
    )
    results = (
        db.query(AnalysisResult)
        .filter(AnalysisResult.investigation_id.in_(inv_ids))
        .order_by(AnalysisResult.created_at.desc())
        .limit(5)
        .all()
    )

    ent_dist: Dict[str, int] = {}
    for e in entities:
        ent_dist[e.entity_type] = ent_dist.get(e.entity_type, 0) + 1
    rel_dist: Dict[str, int] = {}
    for r in relationships:
        rel_dist[r.relationship_type] = rel_dist.get(r.relationship_type, 0) + 1

    graphs_count = (
        db.query(NetworkMetric.investigation_id)
        .filter(NetworkMetric.investigation_id.in_(inv_ids))
        .distinct()
        .count()
    )

    return {
        "stats": {
            "assigned_investigations": len(invs),
            "processed_records": processed_records,
            "extracted_entities": len(entities),
            "identified_relationships": len(relationships),
            "generated_graphs": graphs_count,
            "analysis_tasks": len(jobs),
        },
        "charts": {
            "entity_distribution": [{"name": k, "value": v} for k, v in ent_dist.items()],
            "relationship_distribution": [{"name": k, "value": v} for k, v in rel_dist.items()],
        },
        "recent_results": [
            {
                "id": res.id,
                "investigation_id": res.investigation_id,
                "title": res.title,
                "status": res.status,
                "submitted_at": res.submitted_at,
                "created_at": res.created_at,
            }
            for res in results
        ],
        "recent_jobs": [
            {
                "id": j.id,
                "investigation_id": j.investigation_id,
                "job_type": j.job_type,
                "status": j.status,
                "progress_pct": j.progress_pct,
                "current_stage": j.current_stage,
                "created_at": j.created_at,
            }
            for j in jobs[:6]
        ],
    }


@router.get("/analysts")
def list_available_analysts(
    _current_user: User = Depends(require_roles("investigator", "admin")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name == "analyst", User.is_active.is_(True), User.deleted_at.is_(None))
        .all()
    )
    return [{"id": u.id, "full_name": u.full_name, "email": u.email, "department": u.department} for u in rows]


@router.post("/analyst/datasets/{dataset_id}/preprocess")
def preprocess_dataset_endpoint(
    dataset_id: int,
    request: Request,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    ds = db.query(UploadedDataset).filter(UploadedDataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found.")
    get_authorized_investigation(db, current_user, ds.investigation_id)

    summary = preprocess_single_dataset(db, ds)
    log_audit(
        db,
        action="dataset_preprocessed",
        resource_type="uploaded_dataset",
        resource_id=str(ds.id),
        user=current_user,
        request=request,
        details=summary,
    )
    db.commit()
    return {"dataset_id": ds.id, "processing_status": ds.processing_status, "preprocessing_summary": summary}


@router.get("/analyst/datasets/{dataset_id}/records")
def get_dataset_records_comparison(
    dataset_id: int,
    limit: int = 50,
    offset: int = 0,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    ds = db.query(UploadedDataset).filter(UploadedDataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found.")
    get_authorized_investigation(db, current_user, ds.investigation_id)

    total = db.query(SourceRecord).filter(SourceRecord.dataset_id == ds.id).count()
    rows = (
        db.query(SourceRecord)
        .filter(SourceRecord.dataset_id == ds.id)
        .order_by(SourceRecord.record_index.asc())
        .offset(offset)
        .limit(min(limit, 200))
        .all()
    )
    return {
        "dataset_id": ds.id,
        "original_filename": ds.original_filename,
        "processing_status": ds.processing_status,
        "preprocessing_summary": ds.preprocessing_summary,
        "total": total,
        "records": [
            {
                "id": r.id,
                "record_index": r.record_index,
                "raw_data": r.raw_data,
                "cleaned_data": r.cleaned_data,
                "transformations_log": r.transformations_log or [],
                "validation_errors": r.validation_errors or [],
                "is_duplicate": r.is_duplicate,
                "has_missing_values": r.has_missing_values,
            }
            for r in rows
        ],
    }


@router.post("/analyst/investigations/{investigation_id}/extract")
def run_entity_relationship_extraction(
    investigation_id: int,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    datasets = db.query(UploadedDataset).filter(UploadedDataset.investigation_id == investigation_id).all()
    for ds in datasets:
        if ds.processing_status != "preprocessed":
            preprocess_single_dataset(db, ds)

    stats = extract_entities_and_relationships(db, investigation_id)
    log_audit(
        db,
        action="nlp_extraction_executed",
        resource_type="investigation",
        resource_id=str(investigation_id),
        user=current_user,
        request=request,
        details=stats,
    )
    db.commit()
    return stats


@router.get("/analyst/investigations/{investigation_id}/entities", response_model=List[EntityOut])
def list_investigation_entities(
    investigation_id: int,
    entity_type: Optional[str] = None,
    verification_status: Optional[str] = None,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    q = db.query(Entity).filter(Entity.investigation_id == investigation_id)
    if entity_type:
        q = q.filter(Entity.entity_type == entity_type)
    if verification_status:
        q = q.filter(Entity.verification_status == verification_status)
    rows = q.order_by(Entity.id.asc()).all()
    out = []
    for e in rows:
        mcount = db.query(EntityMention).filter(EntityMention.entity_id == e.id).count()
        out.append(
            EntityOut(
                id=e.id,
                investigation_id=e.investigation_id,
                entity_code=e.entity_code,
                canonical_name=e.canonical_name,
                normalized_name=e.normalized_name,
                entity_type=e.entity_type,
                attributes=e.attributes,
                extraction_method=e.extraction_method,
                confidence_score=e.confidence_score,
                verification_status=e.verification_status,
                merged_into_id=e.merged_into_id,
                mention_count=mcount,
                created_at=e.created_at,
            )
        )
    return out


@router.patch("/analyst/entities/{entity_id}", response_model=EntityOut)
def update_entity(
    entity_id: int,
    payload: EntityUpdateRequest,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    ent = db.query(Entity).filter(Entity.id == entity_id).first()
    if not ent:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Entity not found.")
    get_authorized_investigation(db, current_user, ent.investigation_id)

    if payload.canonical_name is not None:
        ent.canonical_name = payload.canonical_name.strip()
        ent.normalized_name = payload.canonical_name.strip().lower()
    if payload.entity_type is not None:
        ent.entity_type = payload.entity_type
    if payload.verification_status is not None:
        ent.verification_status = payload.verification_status
        if payload.verification_status == "verified":
            ent.verified_by = current_user.id
            ent.verified_at = datetime.now(timezone.utc)
    if payload.attributes is not None:
        ent.attributes = payload.attributes

    log_audit(
        db,
        action="entity_updated",
        resource_type="entity",
        resource_id=str(ent.id),
        user=current_user,
        request=request,
        details={"verification_status": ent.verification_status, "canonical_name": ent.canonical_name},
    )
    db.commit()
    db.refresh(ent)
    mcount = db.query(EntityMention).filter(EntityMention.entity_id == ent.id).count()
    return EntityOut(
        id=ent.id,
        investigation_id=ent.investigation_id,
        entity_code=ent.entity_code,
        canonical_name=ent.canonical_name,
        normalized_name=ent.normalized_name,
        entity_type=ent.entity_type,
        attributes=ent.attributes,
        extraction_method=ent.extraction_method,
        confidence_score=ent.confidence_score,
        verification_status=ent.verification_status,
        merged_into_id=ent.merged_into_id,
        mention_count=mcount,
        created_at=ent.created_at,
    )


@router.get("/analyst/investigations/{investigation_id}/entity-matches", response_model=List[EntityMatchOut])
def list_entity_matches(
    investigation_id: int,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    matches = (
        db.query(EntityMatch)
        .filter(EntityMatch.investigation_id == investigation_id)
        .order_by(EntityMatch.similarity_score.desc())
        .all()
    )
    out = []
    for m in matches:
        ea = db.query(Entity).filter(Entity.id == m.entity_a_id).first()
        eb = db.query(Entity).filter(Entity.id == m.entity_b_id).first()
        if ea and eb:
            out.append(
                EntityMatchOut(
                    id=m.id,
                    investigation_id=m.investigation_id,
                    entity_a_id=ea.id,
                    entity_a_name=ea.canonical_name,
                    entity_b_id=eb.id,
                    entity_b_name=eb.canonical_name,
                    entity_type=ea.entity_type,
                    similarity_score=m.similarity_score,
                    match_reason=m.match_reason,
                    status=m.status,
                    created_at=m.created_at,
                )
            )
    return out


@router.post("/analyst/entity-matches/{match_id}/resolve")
def resolve_entity_match(
    match_id: int,
    payload: EntityMatchResolveRequest,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    match = db.query(EntityMatch).filter(EntityMatch.id == match_id).first()
    if not match:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Entity match candidate not found.")
    get_authorized_investigation(db, current_user, match.investigation_id)

    if payload.action == "dismiss":
        match.status = "dismissed"
        match.reviewed_by = current_user.id
        match.reviewed_at = datetime.now(timezone.utc)
        log_audit(
            db,
            action="entity_match_dismissed",
            resource_type="entity_match",
            resource_id=str(match.id),
            user=current_user,
            request=request,
        )
        db.commit()
        return {"status": "dismissed", "match_id": match.id}

    keep_id = payload.keep_entity_id or match.entity_a_id
    if keep_id not in {match.entity_a_id, match.entity_b_id}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid keep_entity_id.")
    drop_id = match.entity_b_id if keep_id == match.entity_a_id else match.entity_a_id

    drop_ent = db.query(Entity).filter(Entity.id == drop_id).first()
    keep_ent = db.query(Entity).filter(Entity.id == keep_id).first()
    if not drop_ent or not keep_ent:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Entity missing.")

    # Reassign mentions and relationships to kept entity
    db.query(EntityMention).filter(EntityMention.entity_id == drop_id).update({"entity_id": keep_id})
    db.query(Relationship).filter(Relationship.source_entity_id == drop_id).update({"source_entity_id": keep_id})
    db.query(Relationship).filter(Relationship.target_entity_id == drop_id).update({"target_entity_id": keep_id})

    drop_ent.verification_status = "merged"
    drop_ent.merged_into_id = keep_id
    keep_ent.verification_status = "verified"
    keep_ent.verified_by = current_user.id
    keep_ent.verified_at = datetime.now(timezone.utc)

    match.status = "merged"
    match.reviewed_by = current_user.id
    match.reviewed_at = datetime.now(timezone.utc)

    log_audit(
        db,
        action="entity_merged",
        resource_type="entity_match",
        resource_id=str(match.id),
        user=current_user,
        request=request,
        details={"kept_entity_id": keep_id, "merged_entity_id": drop_id},
    )
    db.commit()
    return {"status": "merged", "kept_entity_id": keep_id, "merged_entity_id": drop_id}


@router.get("/analyst/investigations/{investigation_id}/relationships", response_model=List[RelationshipOut])
def list_investigation_relationships(
    investigation_id: int,
    relationship_type: Optional[str] = None,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    q = db.query(Relationship).filter(Relationship.investigation_id == investigation_id)
    if relationship_type:
        q = q.filter(Relationship.relationship_type == relationship_type)
    rows = q.order_by(Relationship.id.asc()).all()
    entities = {e.id: e for e in db.query(Entity).filter(Entity.investigation_id == investigation_id).all()}

    out = []
    for r in rows:
        src = entities.get(r.source_entity_id)
        dst = entities.get(r.target_entity_id)
        if not src or not dst:
            continue
        out.append(
            RelationshipOut(
                id=r.id,
                investigation_id=r.investigation_id,
                source_entity_id=src.id,
                source_entity_name=src.canonical_name,
                source_entity_type=src.entity_type,
                target_entity_id=dst.id,
                target_entity_name=dst.canonical_name,
                target_entity_type=dst.entity_type,
                relationship_type=r.relationship_type,
                source_record_id=r.source_record_id,
                evidence_reference=r.evidence_reference,
                weight=r.weight,
                attributes=r.attributes,
                extraction_method=r.extraction_method,
                confidence_score=r.confidence_score,
                verification_status=r.verification_status,
                created_at=r.created_at,
            )
        )
    return out


@router.patch("/analyst/relationships/{relationship_id}")
def verify_relationship(
    relationship_id: int,
    payload: RelationshipVerifyRequest,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    rel = db.query(Relationship).filter(Relationship.id == relationship_id).first()
    if not rel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Relationship not found.")
    get_authorized_investigation(db, current_user, rel.investigation_id)

    rel.verification_status = payload.verification_status
    rel.verified_by = current_user.id
    log_audit(
        db,
        action="relationship_verified",
        resource_type="relationship",
        resource_id=str(rel.id),
        user=current_user,
        request=request,
        details={"verification_status": rel.verification_status},
    )
    db.commit()
    return {"id": rel.id, "verification_status": rel.verification_status}


@router.post("/analyst/investigations/{investigation_id}/compute-graph")
def compute_graph_and_patterns(
    investigation_id: int,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    graph_stats = compute_and_store_network_analysis(db, investigation_id)
    pattern_count = detect_and_store_suspicious_patterns(db, investigation_id)
    log_audit(
        db,
        action="graph_analysis_computed",
        resource_type="investigation",
        resource_id=str(investigation_id),
        user=current_user,
        request=request,
        details={**graph_stats, "patterns_detected": pattern_count},
    )
    db.commit()
    return {**graph_stats, "patterns_detected": pattern_count}


@router.get("/investigations/{investigation_id}/network")
def get_investigation_network(
    investigation_id: int,
    entity_types: Optional[str] = None,
    relationship_types: Optional[str] = None,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, investigation_id)
    ent_filter = [t.strip() for t in entity_types.split(",") if t.strip()] if entity_types else None
    rel_filter = [t.strip() for t in relationship_types.split(",") if t.strip()] if relationship_types else None

    G, entity_map, relationships = build_investigation_graph(
        db,
        inv.id,
        entity_types=ent_filter,
        relationship_types=rel_filter,
        include_pending=True,
    )

    metrics_rows = db.query(NetworkMetric).filter(NetworkMetric.investigation_id == inv.id).all()
    metric_map = {m.entity_id: m for m in metrics_rows}

    mentions = db.query(EntityMention).filter(EntityMention.investigation_id == inv.id).all()
    mentions_by_entity: Dict[int, List[int]] = {}
    for m in mentions:
        mentions_by_entity.setdefault(m.entity_id, []).append(m.source_record_id)

    nodes = []
    for eid, ent in entity_map.items():
        met = metric_map.get(eid)
        nodes.append(
            {
                "id": str(eid),
                "numeric_id": eid,
                "label": ent.canonical_name,
                "entity_code": ent.entity_code,
                "entity_type": ent.entity_type,
                "verification_status": ent.verification_status,
                "confidence_score": ent.confidence_score,
                "extraction_method": ent.extraction_method,
                "degree": G.degree(eid) if eid in G else 0,
                "degree_centrality": met.degree_centrality if met else 0.0,
                "betweenness_centrality": met.betweenness_centrality if met else 0.0,
                "closeness_centrality": met.closeness_centrality if met else 0.0,
                "community_id": met.community_id if met else None,
                "explanation": met.explanation if met else "Run graph computation to calculate centrality metrics.",
                "source_record_ids": sorted(set(mentions_by_entity.get(eid, []))),
            }
        )

    edges = []
    for rel in relationships:
        edges.append(
            {
                "id": f"e_{rel.id}",
                "numeric_id": rel.id,
                "source": str(rel.source_entity_id),
                "target": str(rel.target_entity_id),
                "label": rel.relationship_type,
                "relationship_type": rel.relationship_type,
                "evidence_reference": rel.evidence_reference,
                "source_record_id": rel.source_record_id,
                "confidence_score": rel.confidence_score,
                "verification_status": rel.verification_status,
                "attributes": rel.attributes or {},
            }
        )

    communities = (
        db.query(Community)
        .filter(Community.investigation_id == inv.id)
        .order_by(Community.community_index.asc())
        .all()
    )
    patterns = (
        db.query(SuspiciousPattern)
        .filter(SuspiciousPattern.investigation_id == inv.id)
        .order_by(SuspiciousPattern.id.asc())
        .all()
    )

    return {
        "investigation": {
            "id": inv.id,
            "case_number": inv.case_number,
            "title": inv.title,
            "status": inv.status,
        },
        "summary": {
            "node_count": len(nodes),
            "edge_count": len(edges),
            "community_count": len(communities),
            "pattern_count": len(patterns),
        },
        "nodes": nodes,
        "edges": edges,
        "metrics": [
            {
                "entity_id": m.entity_id,
                "entity_name": entity_map[m.entity_id].canonical_name if m.entity_id in entity_map else f"Entity #{m.entity_id}",
                "entity_type": entity_map[m.entity_id].entity_type if m.entity_id in entity_map else "UNKNOWN",
                "degree": m.degree,
                "degree_centrality": m.degree_centrality,
                "betweenness_centrality": m.betweenness_centrality,
                "closeness_centrality": m.closeness_centrality,
                "community_id": m.community_id,
                "explanation": m.explanation,
            }
            for m in sorted(metrics_rows, key=lambda x: x.degree_centrality, reverse=True)
        ],
        "communities": [
            {
                "id": c.id,
                "community_index": c.community_index,
                "label": c.label,
                "member_count": c.member_count,
                "member_entity_ids": c.member_entity_ids,
                "cohesion_score": c.cohesion_score,
                "summary": c.summary,
            }
            for c in communities
        ],
        "patterns": [
            {
                "id": p.id,
                "pattern_type": p.pattern_type,
                "pattern_name": p.pattern_name,
                "involved_entity_ids": p.involved_entity_ids,
                "supporting_record_ids": p.supporting_record_ids,
                "reason_for_flagging": p.reason_for_flagging,
                "priority": p.priority,
                "confidence_score": p.confidence_score,
                "verification_status": p.verification_status,
                "analyst_notes": p.analyst_notes,
            }
            for p in patterns
        ],
    }


@router.get("/investigations/{investigation_id}/shortest-path")
def shortest_path_endpoint(
    investigation_id: int,
    source_id: int,
    target_id: int,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    return compute_shortest_path(db, investigation_id, source_id, target_id)


@router.get("/analyst/investigations/{investigation_id}/patterns")
def list_patterns(
    investigation_id: int,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    patterns = (
        db.query(SuspiciousPattern)
        .filter(SuspiciousPattern.investigation_id == investigation_id)
        .order_by(SuspiciousPattern.id.asc())
        .all()
    )
    entities = {e.id: e.canonical_name for e in db.query(Entity).filter(Entity.investigation_id == investigation_id).all()}
    return [
        {
            "id": p.id,
            "investigation_id": p.investigation_id,
            "pattern_type": p.pattern_type,
            "pattern_name": p.pattern_name,
            "involved_entity_ids": p.involved_entity_ids,
            "involved_entity_names": [entities.get(eid, f"#{eid}") for eid in (p.involved_entity_ids or [])],
            "supporting_record_ids": p.supporting_record_ids,
            "reason_for_flagging": p.reason_for_flagging,
            "priority": p.priority,
            "confidence_score": p.confidence_score,
            "verification_status": p.verification_status,
            "analyst_notes": p.analyst_notes,
            "created_at": p.created_at,
        }
        for p in patterns
    ]


@router.patch("/analyst/patterns/{pattern_id}")
def review_pattern(
    pattern_id: int,
    payload: PatternReviewRequest,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    pat = db.query(SuspiciousPattern).filter(SuspiciousPattern.id == pattern_id).first()
    if not pat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pattern finding not found.")
    get_authorized_investigation(db, current_user, pat.investigation_id)

    pat.verification_status = payload.verification_status
    if payload.analyst_notes is not None:
        pat.analyst_notes = payload.analyst_notes.strip()
    pat.reviewed_by = current_user.id

    log_audit(
        db,
        action="pattern_reviewed",
        resource_type="suspicious_pattern",
        resource_id=str(pat.id),
        user=current_user,
        request=request,
        details={"verification_status": pat.verification_status},
    )
    db.commit()
    return {"id": pat.id, "verification_status": pat.verification_status, "analyst_notes": pat.analyst_notes}


@router.get("/investigations/{investigation_id}/analysis-results")
def list_analysis_results(
    investigation_id: int,
    current_user: User = Depends(require_roles("analyst", "investigator")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    rows = (
        db.query(AnalysisResult)
        .filter(AnalysisResult.investigation_id == investigation_id)
        .order_by(AnalysisResult.created_at.desc())
        .all()
    )
    out = []
    for r in rows:
        analyst = db.query(User).filter(User.id == r.analyst_id).first() if r.analyst_id else None
        out.append(
            {
                "id": r.id,
                "investigation_id": r.investigation_id,
                "title": r.title,
                "executive_summary": r.executive_summary,
                "preprocessing_overview": r.preprocessing_overview,
                "graph_summary": r.graph_summary,
                "analyst_observations": r.analyst_observations,
                "analyst_name": analyst.full_name if analyst else "Analyst",
                "status": r.status,
                "submitted_at": r.submitted_at,
                "created_at": r.created_at,
            }
        )
    return out


@router.post("/analyst/analysis-results", status_code=status.HTTP_201_CREATED)
def submit_analysis_result(
    payload: AnalysisResultSubmitRequest,
    request: Request,
    current_user: User = Depends(require_roles("analyst")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, payload.investigation_id)

    datasets = db.query(UploadedDataset).filter(UploadedDataset.investigation_id == inv.id).all()
    entity_count = (
        db.query(Entity)
        .filter(Entity.investigation_id == inv.id, Entity.verification_status.notin_(["rejected", "merged"]))
        .count()
    )
    rel_count = (
        db.query(Relationship)
        .filter(Relationship.investigation_id == inv.id, Relationship.verification_status != "rejected")
        .count()
    )
    pat_count = db.query(SuspiciousPattern).filter(SuspiciousPattern.investigation_id == inv.id).count()
    comm_count = db.query(Community).filter(Community.investigation_id == inv.id).count()

    result = AnalysisResult(
        investigation_id=inv.id,
        analyst_id=current_user.id,
        title=payload.title.strip(),
        executive_summary=payload.executive_summary.strip(),
        analyst_observations=payload.analyst_observations.strip(),
        preprocessing_overview={
            "datasets_count": len(datasets),
            "total_rows": sum(d.row_count for d in datasets),
        },
        graph_summary={
            "entities": entity_count,
            "relationships": rel_count,
            "communities": comm_count,
            "patterns": pat_count,
        },
        status="submitted_to_investigator" if payload.submit_to_investigator else "draft",
        submitted_at=datetime.now(timezone.utc) if payload.submit_to_investigator else None,
    )
    db.add(result)
    db.flush()

    if payload.submit_to_investigator:
        if inv.status in {"open", "active", "under_analysis"}:
            inv.status = "pending_review"
        recipient_ids = set()
        if inv.lead_investigator_id:
            recipient_ids.add(inv.lead_investigator_id)
        for a in (
            db.query(InvestigationAssignment)
            .filter(
                InvestigationAssignment.investigation_id == inv.id,
                InvestigationAssignment.assignment_role == "investigator",
                InvestigationAssignment.is_active.is_(True),
            )
            .all()
        ):
            recipient_ids.add(a.user_id)
        for rid in recipient_ids:
            create_notification(
                db,
                user_id=rid,
                title=f"Analytical Report Submitted: {inv.case_number}",
                message=f"Analyst {current_user.full_name} submitted '{result.title}' for investigator review.",
                category="analysis_result",
                link_url=f"/investigator/cases/{inv.id}",
                related_entity_type="investigation",
                related_entity_id=inv.id,
            )

    log_audit(
        db,
        action="analysis_result_submitted",
        resource_type="analysis_result",
        resource_id=str(result.id),
        user=current_user,
        request=request,
        details={"investigation_id": inv.id, "status": result.status},
    )
    db.commit()
    db.refresh(result)
    return {
        "id": result.id,
        "investigation_id": result.investigation_id,
        "title": result.title,
        "status": result.status,
        "submitted_at": result.submitted_at,
    }
