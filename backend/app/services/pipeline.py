from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.analysis import AnalysisJob
from app.models.investigation import Investigation, InvestigationAssignment, SourceRecord, UploadedDataset
from app.services.audit import log_audit
from app.services.graph_analyzer import (
    compute_and_store_network_analysis,
    detect_and_store_suspicious_patterns,
)
from app.services.nlp_extractor import extract_entities_and_relationships
from app.services.notifications import create_notification
from app.services.preprocessing import validate_and_preprocess_dataset


def _append_stage(job: AnalysisJob, stage: str, progress: int, status_val: str, note: str = "") -> None:
    logs: List[Dict[str, Any]] = list(job.stages_log or [])
    logs.append(
        {
            "stage": stage,
            "status": status_val,
            "progress_pct": progress,
            "note": note,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )
    job.stages_log = logs
    job.current_stage = stage
    job.progress_pct = progress
    job.status = status_val


def preprocess_single_dataset(db: Session, dataset: UploadedDataset) -> Dict[str, Any]:
    records_payload, val_summary, prep_summary = validate_and_preprocess_dataset(
        dataset.file_path, dataset.file_format
    )
    db.query(SourceRecord).filter(SourceRecord.dataset_id == dataset.id).delete()
    for item in records_payload:
        db.add(
            SourceRecord(
                dataset_id=dataset.id,
                investigation_id=dataset.investigation_id,
                record_index=item["record_index"],
                raw_data=item["raw_data"],
                cleaned_data=item["cleaned_data"],
                transformations_log=item["transformations_log"],
                validation_errors=item["validation_errors"],
                is_duplicate=item["is_duplicate"],
                has_missing_values=item["has_missing_values"],
                record_hash=item["record_hash"],
            )
        )
    dataset.row_count = val_summary["row_count"]
    dataset.validation_summary = val_summary
    dataset.preprocessing_summary = prep_summary
    dataset.processing_status = "preprocessed"
    dataset.error_message = None
    dataset.processed_at = datetime.now(timezone.utc)
    db.flush()
    return prep_summary


def execute_analysis_job(job_id: int) -> None:
    """Run an analysis job inside its own DB session (safe for FastAPI BackgroundTasks)."""
    db: Session = SessionLocal()
    try:
        job = db.query(AnalysisJob).filter(AnalysisJob.id == job_id).first()
        if not job:
            return
        inv = db.query(Investigation).filter(Investigation.id == job.investigation_id).first()
        if not inv:
            job.status = "failed"
            job.error_message = "Investigation not found."
            db.commit()
            return

        job.started_at = datetime.now(timezone.utc)
        job.error_message = None
        _append_stage(job, "Validating & Preprocessing Datasets", 20, "preprocessing", "Running Pandas validation and normalization")
        db.commit()

        datasets = (
            db.query(UploadedDataset)
            .filter(UploadedDataset.investigation_id == inv.id)
            .all()
        )
        if not datasets:
            job.status = "failed"
            job.progress_pct = 0
            job.current_stage = "Failed"
            job.error_message = "No datasets uploaded for this investigation. Upload CSV, Excel, or PDF records first."
            db.commit()
            return

        preprocessed_count = 0
        for ds in datasets:
            existing_rows = db.query(SourceRecord).filter(SourceRecord.dataset_id == ds.id).count()
            if ds.processing_status != "preprocessed" or existing_rows == 0:
                preprocess_single_dataset(db, ds)
            preprocessed_count += 1

        if job.job_type == "preprocessing":
            _append_stage(job, "Preprocessing Completed", 100, "completed", f"Preprocessed {preprocessed_count} dataset(s)")
            job.completed_at = datetime.now(timezone.utc)
            db.commit()
            return

        _append_stage(
            job,
            "Extracting Entities & Identifying Relationships",
            50,
            "extracting_entities",
            "Running spaCy/regex NER, provenance binding, and candidate matching",
        )
        db.commit()

        nlp_stats = extract_entities_and_relationships(db, inv.id)

        if job.job_type == "entity_extraction":
            _append_stage(
                job,
                "Entity & Relationship Extraction Completed",
                100,
                "completed",
                f"Entities: {nlp_stats['total_entities']}, Relationships created: {nlp_stats['relationships_created']}",
            )
            job.completed_at = datetime.now(timezone.utc)
            db.commit()
            return

        _append_stage(
            job,
            "Computing NetworkX Graph Metrics & Communities",
            75,
            "computing_graph",
            "Calculating degree, betweenness, closeness centrality, and communities",
        )
        db.commit()

        graph_stats = compute_and_store_network_analysis(db, inv.id, analysis_job_id=job.id)

        _append_stage(
            job,
            "Detecting Explainable Suspicious Patterns",
            90,
            "detecting_patterns",
            "Evaluating hub, shared-identifier, cluster, and cross-source rules",
        )
        db.commit()

        pattern_count = detect_and_store_suspicious_patterns(db, inv.id, analysis_job_id=job.id)

        if inv.status == "open":
            inv.status = "under_analysis"

        _append_stage(
            job,
            "Analysis Pipeline Completed",
            100,
            "completed",
            (
                f"Nodes: {graph_stats['node_count']}, Edges: {graph_stats['edge_count']}, "
                f"Communities: {graph_stats['community_count']}, Patterns: {pattern_count}"
            ),
        )
        job.completed_at = datetime.now(timezone.utc)

        # Notify investigator and assigned analyst
        notified_users = set()
        if job.requested_by:
            notified_users.add(job.requested_by)
        if inv.lead_investigator_id:
            notified_users.add(inv.lead_investigator_id)
        if job.assigned_analyst_id:
            notified_users.add(job.assigned_analyst_id)
        for assign in (
            db.query(InvestigationAssignment)
            .filter(InvestigationAssignment.investigation_id == inv.id, InvestigationAssignment.is_active.is_(True))
            .all()
        ):
            notified_users.add(assign.user_id)

        for uid in notified_users:
            create_notification(
                db,
                user_id=uid,
                title=f"Analysis Completed: {inv.case_number}",
                message=(
                    f"AI pipeline finished for '{inv.title}'. Extracted {nlp_stats['total_entities']} entities, "
                    f"{graph_stats['edge_count']} active graph links, and {pattern_count} pattern(s) for review."
                ),
                category="analysis",
                link_url=f"/investigator/cases/{inv.id}",
                related_entity_type="investigation",
                related_entity_id=inv.id,
            )

        log_audit(
            db,
            action="analysis_job_completed",
            resource_type="analysis_job",
            resource_id=str(job.id),
            status="success",
            details={
                "investigation_id": inv.id,
                "case_number": inv.case_number,
                "graph_stats": graph_stats,
                "patterns": pattern_count,
            },
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        job = db.query(AnalysisJob).filter(AnalysisJob.id == job_id).first()
        if job:
            _append_stage(job, "Pipeline Failed", job.progress_pct, "failed", str(exc)[:300])
            job.error_message = str(exc)[:1000]
            db.commit()
    finally:
        db.close()
