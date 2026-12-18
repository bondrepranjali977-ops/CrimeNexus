from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any, Dict, List, Optional, Tuple

import networkx as nx
from sklearn.ensemble import IsolationForest
from sqlalchemy.orm import Session

from app.models.analysis import (
    Community,
    Entity,
    EntityMention,
    NetworkMetric,
    Relationship,
    SuspiciousPattern,
)
from app.models.investigation import SourceRecord, UploadedDataset


def build_investigation_graph(
    db: Session,
    investigation_id: int,
    *,
    entity_types: Optional[List[str]] = None,
    relationship_types: Optional[List[str]] = None,
    include_pending: bool = True,
) -> Tuple[nx.Graph, Dict[int, Entity], List[Relationship]]:
    entity_q = db.query(Entity).filter(
        Entity.investigation_id == investigation_id,
        Entity.verification_status.notin_(["rejected", "merged"]),
    )
    if not include_pending:
        entity_q = entity_q.filter(Entity.verification_status == "verified")
    if entity_types:
        entity_q = entity_q.filter(Entity.entity_type.in_(entity_types))

    entities = entity_q.all()
    entity_map = {e.id: e for e in entities}

    rel_q = db.query(Relationship).filter(
        Relationship.investigation_id == investigation_id,
        Relationship.verification_status != "rejected",
    )
    if not include_pending:
        rel_q = rel_q.filter(Relationship.verification_status == "verified")
    if relationship_types:
        rel_q = rel_q.filter(Relationship.relationship_type.in_(relationship_types))

    relationships = [
        r for r in rel_q.all() if r.source_entity_id in entity_map and r.target_entity_id in entity_map
    ]

    G = nx.Graph()
    for eid, ent in entity_map.items():
        G.add_node(
            eid,
            label=ent.canonical_name,
            entity_type=ent.entity_type,
            entity_code=ent.entity_code,
            verification_status=ent.verification_status,
            confidence=ent.confidence_score,
        )

    for rel in relationships:
        u, v = rel.source_entity_id, rel.target_entity_id
        if G.has_edge(u, v):
            G[u][v]["weight"] += float(rel.weight or 1.0)
            G[u][v]["relationship_ids"].append(rel.id)
            if rel.relationship_type not in G[u][v]["relationship_types"]:
                G[u][v]["relationship_types"].append(rel.relationship_type)
        else:
            G.add_edge(
                u,
                v,
                weight=float(rel.weight or 1.0),
                relationship_ids=[rel.id],
                relationship_types=[rel.relationship_type],
                evidence_reference=rel.evidence_reference,
            )

    return G, entity_map, relationships


def compute_and_store_network_analysis(
    db: Session,
    investigation_id: int,
    analysis_job_id: Optional[int] = None,
) -> Dict[str, Any]:
    G, entity_map, relationships = build_investigation_graph(db, investigation_id, include_pending=True)

    # Clear prior computed metrics & communities for this investigation so latest reflects current verified graph
    db.query(NetworkMetric).filter(NetworkMetric.investigation_id == investigation_id).delete()
    db.query(Community).filter(Community.investigation_id == investigation_id).delete()
    db.flush()

    if G.number_of_nodes() == 0:
        return {
            "node_count": 0,
            "edge_count": 0,
            "connected_components": 0,
            "community_count": 0,
            "density": 0.0,
        }

    deg_cent = nx.degree_centrality(G)
    bet_cent = nx.betweenness_centrality(G, normalized=True)
    close_cent = nx.closeness_centrality(G)
    components = list(nx.connected_components(G))

    if G.number_of_edges() > 0:
        try:
            raw_communities = list(nx.algorithms.community.greedy_modularity_communities(G))
        except Exception:
            raw_communities = components
    else:
        raw_communities = [{n} for n in G.nodes()]

    node_to_comm: Dict[int, int] = {}
    for idx, comm_nodes in enumerate(raw_communities, start=1):
        member_ids = sorted(int(n) for n in comm_nodes)
        for n in member_ids:
            node_to_comm[n] = idx
        sub = G.subgraph(member_ids)
        cohesion = float(nx.density(sub)) if len(member_ids) > 1 else 1.0
        sample_names = [entity_map[n].canonical_name for n in member_ids[:4] if n in entity_map]
        summary = (
            f"Subgroup #{idx} comprises {len(member_ids)} connected entities "
            f"(internal density {cohesion:.2f}), including {', '.join(sample_names)}."
        )
        db.add(
            Community(
                investigation_id=investigation_id,
                analysis_job_id=analysis_job_id,
                community_index=idx,
                label=f"Cluster {idx}",
                member_count=len(member_ids),
                member_entity_ids=member_ids,
                cohesion_score=round(cohesion, 4),
                summary=summary,
            )
        )

    for node_id in G.nodes():
        d = int(G.degree(node_id))
        dc = float(deg_cent.get(node_id, 0.0))
        bc = float(bet_cent.get(node_id, 0.0))
        cc = float(close_cent.get(node_id, 0.0))
        cid = node_to_comm.get(node_id)

        parts = []
        if d == 0:
            parts.append("Isolated entity with no active links in current graph.")
        else:
            parts.append(f"Connected directly to {d} distinct entity node(s) (degree centrality {dc:.3f}).")
        if bc >= 0.15:
            parts.append(f"Acts as a structural bridge between clusters (betweenness {bc:.3f}).")
        if cc >= 0.45 and d > 0:
            parts.append(f"Short average distance to other reachable entities (closeness {cc:.3f}).")
        if cid is not None:
            parts.append(f"Grouped in Cluster {cid}.")

        db.add(
            NetworkMetric(
                investigation_id=investigation_id,
                analysis_job_id=analysis_job_id,
                entity_id=int(node_id),
                degree=d,
                degree_centrality=round(dc, 4),
                betweenness_centrality=round(bc, 4),
                closeness_centrality=round(cc, 4),
                community_id=cid,
                explanation=" ".join(parts),
            )
        )

    db.flush()
    return {
        "node_count": G.number_of_nodes(),
        "edge_count": G.number_of_edges(),
        "connected_components": len(components),
        "community_count": len(raw_communities),
        "density": round(float(nx.density(G)), 4),
    }


def detect_and_store_suspicious_patterns(
    db: Session,
    investigation_id: int,
    analysis_job_id: Optional[int] = None,
) -> int:
    """
    Explainable, non-accusatory pattern detection.
    Never labels people as criminals; flags 'Potential connection requiring investigation.'
    """
    G, entity_map, relationships = build_investigation_graph(db, investigation_id, include_pending=True)
    db.query(SuspiciousPattern).filter(SuspiciousPattern.investigation_id == investigation_id).delete()
    db.flush()

    if G.number_of_nodes() == 0:
        return 0

    created = 0

    # Map entity -> supporting source record IDs
    mentions = (
        db.query(EntityMention)
        .filter(EntityMention.investigation_id == investigation_id)
        .all()
    )
    entity_records: Dict[int, set[int]] = defaultdict(set)
    for m in mentions:
        entity_records[m.entity_id].add(m.source_record_id)

    # Rule 1: High-Connectivity Hub (entities linked to >= 3 distinct entities)
    deg_cent = nx.degree_centrality(G)
    for node_id, deg in sorted(G.degree(), key=lambda x: x[1], reverse=True):
        if deg >= 3:
            ent = entity_map[node_id]
            rec_ids = sorted(entity_records.get(node_id, set()))
            if not rec_ids:
                rec_ids = sorted({r.source_record_id for r in relationships if r.source_record_id and (r.source_entity_id == node_id or r.target_entity_id == node_id)})
            db.add(
                SuspiciousPattern(
                    investigation_id=investigation_id,
                    analysis_job_id=analysis_job_id,
                    pattern_type="high_degree_hub",
                    pattern_name=f"High-Connectivity Hub: {ent.canonical_name}",
                    involved_entity_ids=[node_id],
                    supporting_record_ids=rec_ids,
                    reason_for_flagging=(
                        f"Potential connection requiring investigation: '{ent.canonical_name}' ({ent.entity_type}) "
                        f"connects directly to {deg} distinct entities (degree centrality {deg_cent[node_id]:.3f})."
                    ),
                    priority="high" if deg >= 5 else "medium",
                    confidence_score=min(0.95, 0.65 + 0.05 * deg),
                    verification_status="pending_review",
                )
            )
            created += 1
            if created >= 5:
                break

    # Rule 2: Shared Identifier Across Multiple Persons
    for node_id, ent in entity_map.items():
        if ent.entity_type in {"PHONE_NUMBER", "BANK_ACCOUNT", "EMAIL", "SOCIAL_MEDIA_ACCOUNT"}:
            person_neighbors = [
                n for n in G.neighbors(node_id)
                if n in entity_map and entity_map[n].entity_type == "PERSON"
            ]
            if len(person_neighbors) >= 2:
                rec_ids = sorted(entity_records.get(node_id, set()))
                names = ", ".join(entity_map[n].canonical_name for n in person_neighbors[:5])
                db.add(
                    SuspiciousPattern(
                        investigation_id=investigation_id,
                        analysis_job_id=analysis_job_id,
                        pattern_type="shared_identifier",
                        pattern_name=f"Shared Identifier Across Multiple Persons ({ent.canonical_name})",
                        involved_entity_ids=[node_id] + person_neighbors,
                        supporting_record_ids=rec_ids,
                        reason_for_flagging=(
                            f"Potential connection requiring investigation: Identifier '{ent.canonical_name}' "
                            f"({ent.entity_type}) is associated with {len(person_neighbors)} separate person records ({names})."
                        ),
                        priority="high",
                        confidence_score=0.91,
                        verification_status="pending_review",
                    )
                )
                created += 1

    # Rule 3: Closely Connected Subgroup
    communities = db.query(Community).filter(Community.investigation_id == investigation_id).all()
    for comm in communities:
        if comm.member_count >= 4 and comm.cohesion_score >= 0.35:
            rec_ids = sorted({
                rid
                for eid in comm.member_entity_ids
                for rid in entity_records.get(eid, set())
            })
            db.add(
                SuspiciousPattern(
                    investigation_id=investigation_id,
                    analysis_job_id=analysis_job_id,
                    pattern_type="dense_cluster",
                    pattern_name=f"Tightly Interconnected Subgroup ({comm.label})",
                    involved_entity_ids=comm.member_entity_ids,
                    supporting_record_ids=rec_ids[:20],
                    reason_for_flagging=(
                        f"Potential connection requiring investigation: {comm.label} shows {comm.member_count} "
                        f"closely linked entities with internal cohesion score {comm.cohesion_score:.2f}."
                    ),
                    priority="medium",
                    confidence_score=0.82,
                    verification_status="pending_review",
                )
            )
            created += 1

    # Rule 4: Cross-Dataset Recurrence (entity appearing across >= 2 distinct dataset types)
    rec_ds_map: Dict[int, str] = {}
    records = db.query(SourceRecord).filter(SourceRecord.investigation_id == investigation_id).all()
    datasets = {d.id: d.dataset_type for d in db.query(UploadedDataset).filter(UploadedDataset.investigation_id == investigation_id).all()}
    for r in records:
        rec_ds_map[r.id] = datasets.get(r.dataset_id, "other")

    for eid, rec_ids in entity_records.items():
        if eid not in entity_map or entity_map[eid].entity_type != "PERSON":
            continue
        ds_types = sorted({rec_ds_map.get(rid, "other") for rid in rec_ids})
        if len(ds_types) >= 2:
            ent = entity_map[eid]
            db.add(
                SuspiciousPattern(
                    investigation_id=investigation_id,
                    analysis_job_id=analysis_job_id,
                    pattern_type="cross_dataset_recurrence",
                    pattern_name=f"Cross-Source Entity Recurrence: {ent.canonical_name}",
                    involved_entity_ids=[eid],
                    supporting_record_ids=sorted(rec_ids),
                    reason_for_flagging=(
                        f"Potential connection requiring investigation: '{ent.canonical_name}' appears across "
                        f"{len(ds_types)} distinct evidence sources ({', '.join(ds_types).upper()}) in {len(rec_ids)} record(s)."
                    ),
                    priority="high" if len(ds_types) >= 3 else "medium",
                    confidence_score=0.87,
                    verification_status="pending_review",
                )
            )
            created += 1

    # Rule 5: Repeated Contact or Transaction Burst between same pair
    pair_counts: Dict[Tuple[int, int, str], List[int]] = defaultdict(list)
    for rel in relationships:
        if rel.relationship_type in {"CONTACTED", "TRANSACTION_WITH"}:
            a, b = min(rel.source_entity_id, rel.target_entity_id), max(rel.source_entity_id, rel.target_entity_id)
            if rel.source_record_id:
                pair_counts[(a, b, rel.relationship_type)].append(rel.source_record_id)

    for (a, b, rtype), rids in pair_counts.items():
        if len(rids) >= 2 and a in entity_map and b in entity_map:
            db.add(
                SuspiciousPattern(
                    investigation_id=investigation_id,
                    analysis_job_id=analysis_job_id,
                    pattern_type="repeated_interaction_burst",
                    pattern_name=f"Repeated {rtype.replace('_', ' ').title()}: {entity_map[a].canonical_name} ↔ {entity_map[b].canonical_name}",
                    involved_entity_ids=[a, b],
                    supporting_record_ids=sorted(set(rids)),
                    reason_for_flagging=(
                        f"Potential connection requiring investigation: {len(rids)} repeated {rtype} "
                        f"records link '{entity_map[a].canonical_name}' and '{entity_map[b].canonical_name}'."
                    ),
                    priority="medium",
                    confidence_score=0.84,
                    verification_status="pending_review",
                )
            )
            created += 1

    # Rule 6: Scikit-learn IsolationForest Structural Outlier Detection on Network Features
    metrics = db.query(NetworkMetric).filter(NetworkMetric.investigation_id == investigation_id).all()
    if len(metrics) >= 5:
        feature_rows = [
            [
                float(m.degree),
                float(m.degree_centrality),
                float(m.betweenness_centrality),
                float(m.closeness_centrality),
            ]
            for m in metrics
            if m.entity_id in entity_map
        ]
        metric_refs = [m for m in metrics if m.entity_id in entity_map]
        if len(feature_rows) >= 5:
            try:
                iso = IsolationForest(contamination=0.15, random_state=42)
                preds = iso.fit_predict(feature_rows)
                scores = iso.decision_function(feature_rows)
                for idx, pred in enumerate(preds):
                    if pred == -1:
                        m = metric_refs[idx]
                        ent = entity_map[m.entity_id]
                        rec_ids = sorted(entity_records.get(m.entity_id, set()))
                        anom_conf = round(min(0.95, max(0.65, 0.80 - float(scores[idx]))), 2)
                        db.add(
                            SuspiciousPattern(
                                investigation_id=investigation_id,
                                analysis_job_id=analysis_job_id,
                                pattern_type="ml_structural_outlier",
                                pattern_name=f"ML Structural Anomaly: {ent.canonical_name}",
                                involved_entity_ids=[m.entity_id],
                                supporting_record_ids=rec_ids[:15],
                                reason_for_flagging=(
                                    f"Potential connection requiring investigation (Scikit-learn IsolationForest): "
                                    f"'{ent.canonical_name}' ({ent.entity_type}) exhibits anomalous graph centrality "
                                    f"(degree={m.degree}, degree_cent={m.degree_centrality:.3f}, "
                                    f"betweenness={m.betweenness_centrality:.3f}, closeness={m.closeness_centrality:.3f})."
                                ),
                                priority="high" if m.betweenness_centrality >= 0.15 or m.degree >= 4 else "medium",
                                confidence_score=anom_conf,
                                verification_status="pending_review",
                            )
                        )
                        created += 1
            except Exception:
                pass

    db.flush()
    return created


def compute_shortest_path(
    db: Session,
    investigation_id: int,
    source_entity_id: int,
    target_entity_id: int,
) -> Dict[str, Any]:
    G, entity_map, _ = build_investigation_graph(db, investigation_id, include_pending=True)
    if source_entity_id not in G or target_entity_id not in G:
        return {"found": False, "reason": "One or both entities are not in the active network graph.", "path": []}
    try:
        path_ids = nx.shortest_path(G, source=source_entity_id, target=target_entity_id)
        nodes = [
            {
                "id": eid,
                "name": entity_map[eid].canonical_name,
                "entity_type": entity_map[eid].entity_type,
            }
            for eid in path_ids
        ]
        edges = []
        for idx in range(len(path_ids) - 1):
            u, v = path_ids[idx], path_ids[idx + 1]
            data = G[u][v]
            edges.append(
                {
                    "source": u,
                    "target": v,
                    "relationship_types": data.get("relationship_types", []),
                    "evidence_reference": data.get("evidence_reference", ""),
                }
            )
        return {
            "found": True,
            "hop_count": len(path_ids) - 1,
            "path": nodes,
            "edges": edges,
        }
    except nx.NetworkXNoPath:
        return {"found": False, "reason": "No connecting path exists between these entities.", "path": []}
