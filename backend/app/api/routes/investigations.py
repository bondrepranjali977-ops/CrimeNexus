from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import (
    get_authorized_investigation,
    get_current_user,
    query_authorized_investigations,
    require_roles,
)
from app.models.analysis import AnalysisJob, Entity, Relationship, SuspiciousPattern
from app.models.auth import Role, User
from app.models.investigation import (
    CrimeReport,
    EvidenceFile,
    Investigation,
    InvestigationAssignment,
    InvestigationNote,
    InvestigationReport,
    UploadedDataset,
)
from app.models.system import DataSourceConfig
from app.schemas.investigations import (
    AnalysisJobOut,
    AnalysisJobRequest,
    DatasetOut,
    GeneratePdfReportRequest,
    InvestigationAssignmentOut,
    InvestigationCreate,
    InvestigationNoteCreate,
    InvestigationNoteOut,
    InvestigationOut,
    InvestigationReportOut,
    InvestigationUpdate,
)
from app.services.audit import log_audit
from app.services.file_storage import DATASET_ALLOWED_EXTS, EVIDENCE_ALLOWED_EXTS, save_validated_upload
from app.services.notifications import create_notification
from app.services.pdf_report import generate_investigation_pdf_report
from app.services.pipeline import execute_analysis_job
from app.services.preprocessing import validate_and_preprocess_dataset


router = APIRouter(tags=["Investigations & Reports"])


def _serialize_investigation(db: Session, inv: Investigation) -> InvestigationOut:
    lead = (
        db.query(User).filter(User.id == inv.lead_investigator_id).first()
        if inv.lead_investigator_id
        else None
    )
    assign_rows = (
        db.query(InvestigationAssignment)
        .filter(
            InvestigationAssignment.investigation_id == inv.id,
            InvestigationAssignment.is_active.is_(True),
        )
        .all()
    )
    assignments_out: List[InvestigationAssignmentOut] = []
    for a in assign_rows:
        u = db.query(User).filter(User.id == a.user_id).first()
        if u:
            assignments_out.append(
                InvestigationAssignmentOut(
                    id=a.id,
                    user_id=u.id,
                    user_name=u.full_name,
                    user_email=u.email,
                    assignment_role=a.assignment_role,
                    access_level=a.access_level,
                    assigned_at=a.assigned_at,
                )
            )
    return InvestigationOut(
        id=inv.id,
        case_number=inv.case_number,
        title=inv.title,
        description=inv.description,
        crime_category=inv.crime_category,
        incident_location=inv.incident_location,
        incident_date=inv.incident_date,
        priority=inv.priority,
        status=inv.status,
        is_confidential=inv.is_confidential,
        lead_investigator_id=inv.lead_investigator_id,
        lead_investigator_name=lead.full_name if lead else None,
        dataset_count=db.query(UploadedDataset).filter(UploadedDataset.investigation_id == inv.id).count(),
        entity_count=db.query(Entity)
        .filter(Entity.investigation_id == inv.id, Entity.verification_status.notin_(["rejected", "merged"]))
        .count(),
        relationship_count=db.query(Relationship)
        .filter(Relationship.investigation_id == inv.id, Relationship.verification_status != "rejected")
        .count(),
        pattern_count=db.query(SuspiciousPattern)
        .filter(SuspiciousPattern.investigation_id == inv.id)
        .count(),
        assignments=assignments_out,
        created_at=inv.created_at,
        updated_at=inv.updated_at,
    )


def _serialize_dataset(db: Session, d: UploadedDataset) -> DatasetOut:
    inv = db.query(Investigation).filter(Investigation.id == d.investigation_id).first()
    return DatasetOut(
        id=d.id,
        investigation_id=d.investigation_id,
        case_number=inv.case_number if inv else None,
        dataset_type=d.dataset_type,
        original_filename=d.original_filename,
        file_format=d.file_format,
        file_size=d.file_size,
        row_count=d.row_count,
        processing_status=d.processing_status,
        validation_summary=d.validation_summary,
        preprocessing_summary=d.preprocessing_summary,
        error_message=d.error_message,
        uploaded_at=d.uploaded_at,
        processed_at=d.processed_at,
    )


def _serialize_job(db: Session, j: AnalysisJob) -> AnalysisJobOut:
    inv = db.query(Investigation).filter(Investigation.id == j.investigation_id).first()
    return AnalysisJobOut(
        id=j.id,
        investigation_id=j.investigation_id,
        case_number=inv.case_number if inv else None,
        investigation_title=inv.title if inv else None,
        requested_by=j.requested_by,
        assigned_analyst_id=j.assigned_analyst_id,
        job_type=j.job_type,
        status=j.status,
        progress_pct=j.progress_pct,
        current_stage=j.current_stage,
        stages_log=j.stages_log,
        error_message=j.error_message,
        retry_count=j.retry_count,
        started_at=j.started_at,
        completed_at=j.completed_at,
        created_at=j.created_at,
    )


@router.get("/investigator/dashboard")
def investigator_dashboard(
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    invs = (
        query_authorized_investigations(db, current_user)
        .order_by(Investigation.updated_at.desc())
        .all()
    )
    pending_reports_count = (
        db.query(CrimeReport)
        .filter(
            CrimeReport.deleted_at.is_(None),
            CrimeReport.status.in_(["submitted", "under_review", "additional_info_required"]),
        )
        .count()
    )

    by_status = {}
    by_category = {}
    for inv in invs:
        by_status[inv.status] = by_status.get(inv.status, 0) + 1
        by_category[inv.crime_category] = by_category.get(inv.crime_category, 0) + 1

    return {
        "stats": {
            "total_investigations": len(invs),
            "active_cases": sum(1 for i in invs if i.status in {"open", "active"}),
            "pending_reports": pending_reports_count,
            "cases_under_analysis": sum(1 for i in invs if i.status in {"under_analysis", "pending_review"}),
            "completed_investigations": sum(1 for i in invs if i.status in {"completed", "closed"}),
        },
        "charts": {
            "by_status": [{"name": k.replace("_", " ").title(), "value": v} for k, v in by_status.items()],
            "by_category": [{"name": k, "value": v} for k, v in by_category.items()],
        },
        "recent_cases": [_serialize_investigation(db, i) for i in invs[:6]],
    }


@router.get("/investigations", response_model=List[InvestigationOut])
def list_investigations(
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    q = query_authorized_investigations(db, current_user)
    if status_filter:
        q = q.filter(Investigation.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            (Investigation.title.ilike(term))
            | (Investigation.case_number.ilike(term))
            | (Investigation.crime_category.ilike(term))
        )
    items = q.order_by(Investigation.updated_at.desc()).all()
    return [_serialize_investigation(db, i) for i in items]


@router.post("/investigations", response_model=InvestigationOut, status_code=status.HTTP_201_CREATED)
def create_investigation(
    payload: InvestigationCreate,
    request: Request,
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    count = db.query(Investigation).count() + 1
    case_number = f"CNX-{datetime.now(timezone.utc).year}-{count:04d}"

    inv = Investigation(
        case_number=case_number,
        title=payload.title.strip(),
        description=payload.description.strip(),
        crime_category=payload.crime_category.strip(),
        incident_location=payload.incident_location.strip() if payload.incident_location else None,
        incident_date=payload.incident_date,
        priority=payload.priority,
        status="active",
        is_confidential=payload.is_confidential,
        lead_investigator_id=current_user.id,
        created_by=current_user.id,
    )
    db.add(inv)
    db.flush()

    db.add(
        InvestigationAssignment(
            investigation_id=inv.id,
            user_id=current_user.id,
            assignment_role="investigator",
            assigned_by=current_user.id,
        )
    )

    if payload.assigned_analyst_id:
        analyst_user = (
            db.query(User)
            .join(Role, User.role_id == Role.id)
            .filter(User.id == payload.assigned_analyst_id, Role.name == "analyst", User.is_active.is_(True))
            .first()
        )
        if analyst_user:
            db.add(
                InvestigationAssignment(
                    investigation_id=inv.id,
                    user_id=analyst_user.id,
                    assignment_role="analyst",
                    assigned_by=current_user.id,
                )
            )
            create_notification(
                db,
                user_id=analyst_user.id,
                title=f"Investigation Assigned: {inv.case_number}",
                message=f"You have been assigned as Analyst on '{inv.title}'.",
                category="assignment",
                link_url="/analyst/investigations",
                related_entity_type="investigation",
                related_entity_id=inv.id,
            )

    db.add(
        InvestigationNote(
            investigation_id=inv.id,
            author_id=current_user.id,
            note_type="timeline_event",
            title="Investigation Created",
            content=f"Case {inv.case_number} initiated by {current_user.full_name}.",
            event_timestamp=datetime.now(timezone.utc),
        )
    )
    log_audit(
        db,
        action="investigation_created",
        resource_type="investigation",
        resource_id=str(inv.id),
        user=current_user,
        request=request,
        details={"case_number": inv.case_number},
    )
    db.commit()
    db.refresh(inv)
    return _serialize_investigation(db, inv)


@router.get("/investigations/{investigation_id}", response_model=InvestigationOut)
def get_investigation_detail(
    investigation_id: int,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, investigation_id)
    return _serialize_investigation(db, inv)


@router.patch("/investigations/{investigation_id}", response_model=InvestigationOut)
def update_investigation(
    investigation_id: int,
    payload: InvestigationUpdate,
    request: Request,
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, investigation_id)
    old_status = inv.status

    if payload.title is not None:
        inv.title = payload.title.strip()
    if payload.description is not None:
        inv.description = payload.description.strip()
    if payload.crime_category is not None:
        inv.crime_category = payload.crime_category.strip()
    if payload.incident_location is not None:
        inv.incident_location = payload.incident_location.strip()
    if payload.incident_date is not None:
        inv.incident_date = payload.incident_date
    if payload.priority is not None:
        inv.priority = payload.priority
    if payload.status is not None:
        inv.status = payload.status

    if payload.assigned_analyst_id is not None:
        analyst_user = (
            db.query(User)
            .join(Role, User.role_id == Role.id)
            .filter(User.id == payload.assigned_analyst_id, Role.name == "analyst", User.is_active.is_(True))
            .first()
        )
        if analyst_user:
            existing = (
                db.query(InvestigationAssignment)
                .filter(
                    InvestigationAssignment.investigation_id == inv.id,
                    InvestigationAssignment.user_id == analyst_user.id,
                    InvestigationAssignment.assignment_role == "analyst",
                )
                .first()
            )
            if not existing:
                db.add(
                    InvestigationAssignment(
                        investigation_id=inv.id,
                        user_id=analyst_user.id,
                        assignment_role="analyst",
                        assigned_by=current_user.id,
                    )
                )
            else:
                existing.is_active = True
            create_notification(
                db,
                user_id=analyst_user.id,
                title=f"Investigation Assigned: {inv.case_number}",
                message=f"You have been assigned to '{inv.title}'.",
                category="assignment",
                link_url="/analyst/investigations",
                related_entity_type="investigation",
                related_entity_id=inv.id,
            )

    if payload.status and payload.status != old_status:
        db.add(
            InvestigationNote(
                investigation_id=inv.id,
                author_id=current_user.id,
                note_type="timeline_event",
                title=f"Status Updated: {payload.status.replace('_', ' ').title()}",
                content=f"Case status changed from {old_status} to {payload.status}.",
                event_timestamp=datetime.now(timezone.utc),
            )
        )
        # Notify linked citizen reporters and assigned analysts
        linked_reports = db.query(CrimeReport).filter(CrimeReport.linked_investigation_id == inv.id).all()
        for lr in linked_reports:
            create_notification(
                db,
                user_id=lr.reporter_id,
                title=f"Linked Case Update ({inv.case_number})",
                message=f"Investigation status for your report {lr.report_number} changed to '{payload.status}'.",
                category="investigation_status",
                link_url=f"/user/reports/{lr.id}",
                related_entity_type="crime_report",
                related_entity_id=lr.id,
            )
        for assign in (
            db.query(InvestigationAssignment)
            .filter(InvestigationAssignment.investigation_id == inv.id, InvestigationAssignment.is_active.is_(True))
            .all()
        ):
            if assign.user_id != current_user.id:
                create_notification(
                    db,
                    user_id=assign.user_id,
                    title=f"Case Status Changed: {inv.case_number}",
                    message=f"'{inv.title}' status changed from {old_status} to {payload.status}.",
                    category="investigation_status",
                    link_url=f"/analyst/investigations",
                    related_entity_type="investigation",
                    related_entity_id=inv.id,
                )

    log_audit(
        db,
        action="investigation_updated",
        resource_type="investigation",
        resource_id=str(inv.id),
        user=current_user,
        request=request,
        details={"status": inv.status, "priority": inv.priority},
    )
    db.commit()
    db.refresh(inv)
    return _serialize_investigation(db, inv)


@router.get("/investigations/{investigation_id}/datasets", response_model=List[DatasetOut])
def list_investigation_datasets(
    investigation_id: int,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    rows = (
        db.query(UploadedDataset)
        .filter(UploadedDataset.investigation_id == investigation_id)
        .order_by(UploadedDataset.uploaded_at.desc())
        .all()
    )
    return [_serialize_dataset(db, d) for d in rows]


@router.get("/datasets", response_model=List[DatasetOut])
def list_all_authorized_datasets(
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    inv_ids = [i.id for i in query_authorized_investigations(db, current_user).all()]
    if not inv_ids:
        return []
    rows = (
        db.query(UploadedDataset)
        .filter(UploadedDataset.investigation_id.in_(inv_ids))
        .order_by(UploadedDataset.uploaded_at.desc())
        .all()
    )
    return [_serialize_dataset(db, d) for d in rows]


@router.post("/investigations/{investigation_id}/datasets", response_model=DatasetOut, status_code=status.HTTP_201_CREATED)
async def upload_investigation_dataset(
    investigation_id: int,
    request: Request,
    dataset_type: str = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, investigation_id)
    allowed_types = {"fir", "cdr", "financial", "criminal_history", "social_media", "other"}
    ds_type = dataset_type.strip().lower()
    if ds_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid dataset_type '{ds_type}'. Allowed: {', '.join(sorted(allowed_types))}",
        )

    ds_cfg = db.query(DataSourceConfig).filter(DataSourceConfig.source_type == ds_type).first()
    if ds_cfg and not ds_cfg.is_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Data source '{ds_cfg.name}' is currently disabled by system administrator.",
        )

    allowed_exts = DATASET_ALLOWED_EXTS
    if ds_cfg and ds_cfg.accepted_formats:
        cfg_exts = {
            ("." + f.strip().lower().lstrip("."))
            for f in ds_cfg.accepted_formats.split(",")
            if f.strip()
        }
        if cfg_exts:
            allowed_exts = cfg_exts

    orig_name, stored_name, file_path, file_size, _sha256, ext = await save_validated_upload(
        file,
        allowed_exts=allowed_exts,
        subdir=f"datasets/inv_{inv.id}",
    )
    if ds_cfg and file_size > ds_cfg.max_file_size_mb * 1024 * 1024:
        Path(file_path).unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds configured {ds_cfg.max_file_size_mb} MB limit for {ds_cfg.name}.",
        )
    fmt = ext.lstrip(".")
    ds = UploadedDataset(
        investigation_id=inv.id,
        uploaded_by=current_user.id,
        dataset_type=ds_type,
        original_filename=orig_name,
        stored_filename=stored_name,
        file_path=file_path,
        file_format=fmt,
        file_size=file_size,
        processing_status="uploaded",
    )
    db.add(ds)
    db.flush()

    try:
        records_payload, val_summary, _ = validate_and_preprocess_dataset(file_path, fmt)
        ds.row_count = val_summary["row_count"]
        ds.validation_summary = val_summary
        ds.processing_status = "validated" if val_summary["is_valid"] else "failed"
        if not val_summary["is_valid"]:
            ds.error_message = "Dataset contains zero rows or columns."
    except Exception as exc:
        ds.processing_status = "failed"
        ds.error_message = f"Validation failed: {str(exc)}"
        ds.validation_summary = {"is_valid": False, "error": str(exc)}

    db.add(
        InvestigationNote(
            investigation_id=inv.id,
            author_id=current_user.id,
            note_type="timeline_event",
            title=f"Dataset Uploaded: {orig_name}",
            content=f"Uploaded {ds_type.upper()} file ({ds.row_count} rows, status: {ds.processing_status}).",
            event_timestamp=datetime.now(timezone.utc),
        )
    )

    for assign in (
        db.query(InvestigationAssignment)
        .filter(
            InvestigationAssignment.investigation_id == inv.id,
            InvestigationAssignment.assignment_role == "analyst",
            InvestigationAssignment.is_active.is_(True),
        )
        .all()
    ):
        create_notification(
            db,
            user_id=assign.user_id,
            title=f"New Dataset Uploaded: {inv.case_number}",
            message=f"{orig_name} ({ds_type.upper()}, {ds.row_count} rows) uploaded for analysis.",
            category="dataset",
            link_url="/analyst/preprocessing",
            related_entity_type="investigation",
            related_entity_id=inv.id,
        )

    log_audit(
        db,
        action="dataset_uploaded",
        resource_type="uploaded_dataset",
        resource_id=str(ds.id),
        user=current_user,
        request=request,
        details={"investigation_id": inv.id, "filename": orig_name, "rows": ds.row_count},
    )
    db.commit()
    db.refresh(ds)
    return _serialize_dataset(db, ds)


@router.get("/investigations/{investigation_id}/notes", response_model=List[InvestigationNoteOut])
def list_investigation_notes(
    investigation_id: int,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    notes = (
        db.query(InvestigationNote)
        .filter(InvestigationNote.investigation_id == investigation_id)
        .order_by(InvestigationNote.created_at.desc())
        .all()
    )
    out = []
    for n in notes:
        author = db.query(User).filter(User.id == n.author_id).first() if n.author_id else None
        out.append(
            InvestigationNoteOut(
                id=n.id,
                investigation_id=n.investigation_id,
                author_id=n.author_id,
                author_name=author.full_name if author else "System",
                note_type=n.note_type,
                title=n.title,
                content=n.content,
                event_timestamp=n.event_timestamp,
                is_confidential=n.is_confidential,
                created_at=n.created_at,
            )
        )
    return out


@router.post("/investigations/{investigation_id}/notes", response_model=InvestigationNoteOut, status_code=status.HTTP_201_CREATED)
def add_investigation_note(
    investigation_id: int,
    payload: InvestigationNoteCreate,
    request: Request,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    note = InvestigationNote(
        investigation_id=investigation_id,
        author_id=current_user.id,
        note_type=payload.note_type,
        title=payload.title.strip(),
        content=payload.content.strip(),
        event_timestamp=payload.event_timestamp or datetime.now(timezone.utc),
        is_confidential=payload.is_confidential,
    )
    db.add(note)
    log_audit(
        db,
        action="investigation_note_added",
        resource_type="investigation_note",
        resource_id=str(investigation_id),
        user=current_user,
        request=request,
        details={"note_type": payload.note_type},
    )
    db.commit()
    db.refresh(note)
    return InvestigationNoteOut(
        id=note.id,
        investigation_id=note.investigation_id,
        author_id=note.author_id,
        author_name=current_user.full_name,
        note_type=note.note_type,
        title=note.title,
        content=note.content,
        event_timestamp=note.event_timestamp,
        is_confidential=note.is_confidential,
        created_at=note.created_at,
    )


@router.post("/analysis-jobs", response_model=AnalysisJobOut, status_code=status.HTTP_202_ACCEPTED)
def request_analysis_job(
    payload: AnalysisJobRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, payload.investigation_id)

    analyst_id = payload.assigned_analyst_id
    if not analyst_id:
        assign = (
            db.query(InvestigationAssignment)
            .filter(
                InvestigationAssignment.investigation_id == inv.id,
                InvestigationAssignment.assignment_role == "analyst",
                InvestigationAssignment.is_active.is_(True),
            )
            .first()
        )
        if assign:
            analyst_id = assign.user_id

    job = AnalysisJob(
        investigation_id=inv.id,
        requested_by=current_user.id,
        assigned_analyst_id=analyst_id,
        job_type=payload.job_type,
        status="queued",
        progress_pct=5,
        current_stage="Queued for processing",
        stages_log=[
            {
                "stage": "Job Queued",
                "status": "queued",
                "progress_pct": 5,
                "note": f"Requested by {current_user.full_name}",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        ],
    )
    db.add(job)
    db.flush()

    if analyst_id and analyst_id != current_user.id:
        create_notification(
            db,
            user_id=analyst_id,
            title=f"AI Analysis Requested: {inv.case_number}",
            message=f"Analysis job #{job.id} ({payload.job_type}) requested for '{inv.title}'.",
            category="analysis",
            link_url="/analyst/investigations",
            related_entity_type="analysis_job",
            related_entity_id=job.id,
        )

    log_audit(
        db,
        action="analysis_job_requested",
        resource_type="analysis_job",
        resource_id=str(job.id),
        user=current_user,
        request=request,
        details={"investigation_id": inv.id, "job_type": payload.job_type},
    )
    db.commit()
    db.refresh(job)

    background_tasks.add_task(execute_analysis_job, job.id)
    return _serialize_job(db, job)


@router.get("/analysis-jobs", response_model=List[AnalysisJobOut])
def list_analysis_jobs(
    investigation_id: Optional[int] = None,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    inv_ids = [i.id for i in query_authorized_investigations(db, current_user).all()]
    if not inv_ids:
        return []
    q = db.query(AnalysisJob).filter(AnalysisJob.investigation_id.in_(inv_ids))
    if investigation_id is not None:
        get_authorized_investigation(db, current_user, investigation_id)
        q = q.filter(AnalysisJob.investigation_id == investigation_id)
    jobs = q.order_by(AnalysisJob.created_at.desc()).limit(50).all()
    return [_serialize_job(db, j) for j in jobs]


@router.post("/analysis-jobs/{job_id}/retry", response_model=AnalysisJobOut)
def retry_analysis_job(
    job_id: int,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    job = db.query(AnalysisJob).filter(AnalysisJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis job not found.")
    get_authorized_investigation(db, current_user, job.investigation_id)

    job.retry_count = (job.retry_count or 0) + 1
    job.status = "queued"
    job.progress_pct = 5
    job.current_stage = f"Retrying (attempt #{job.retry_count})"
    job.error_message = None
    db.commit()
    db.refresh(job)
    background_tasks.add_task(execute_analysis_job, job.id)
    return _serialize_job(db, job)


@router.post("/investigations/{investigation_id}/reports/pdf", response_model=InvestigationReportOut, status_code=status.HTTP_201_CREATED)
def generate_pdf_report(
    investigation_id: int,
    payload: GeneratePdfReportRequest,
    request: Request,
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, investigation_id)
    rep = generate_investigation_pdf_report(
        db,
        investigation=inv,
        generated_by_user_id=current_user.id,
        title=payload.title,
        investigator_observations=payload.investigator_observations,
    )
    db.add(
        InvestigationNote(
            investigation_id=inv.id,
            author_id=current_user.id,
            note_type="timeline_event",
            title=f"PDF Report Generated: {rep.report_number}",
            content=f"Formal investigation report '{rep.title}' generated.",
            event_timestamp=datetime.now(timezone.utc),
        )
    )
    log_audit(
        db,
        action="pdf_report_generated",
        resource_type="investigation_report",
        resource_id=str(rep.id),
        user=current_user,
        request=request,
        details={"investigation_id": inv.id, "report_number": rep.report_number},
    )
    db.commit()
    db.refresh(rep)
    return InvestigationReportOut(
        id=rep.id,
        investigation_id=rep.investigation_id,
        case_number=inv.case_number,
        report_number=rep.report_number,
        title=rep.title,
        investigator_observations=rep.investigator_observations,
        analyst_observations=rep.analyst_observations,
        file_size=rep.file_size,
        summary_snapshot=rep.summary_snapshot,
        generated_by_name=current_user.full_name,
        generated_at=rep.generated_at,
    )


@router.get("/investigations/reports/all", response_model=List[InvestigationReportOut])
def list_authorized_pdf_reports(
    investigation_id: Optional[int] = None,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    inv_ids = [i.id for i in query_authorized_investigations(db, current_user).all()]
    if not inv_ids:
        return []
    q = db.query(InvestigationReport).filter(InvestigationReport.investigation_id.in_(inv_ids))
    if investigation_id is not None:
        get_authorized_investigation(db, current_user, investigation_id)
        q = q.filter(InvestigationReport.investigation_id == investigation_id)
    rows = q.order_by(InvestigationReport.generated_at.desc()).all()
    out = []
    for r in rows:
        inv = db.query(Investigation).filter(Investigation.id == r.investigation_id).first()
        u = db.query(User).filter(User.id == r.generated_by).first() if r.generated_by else None
        out.append(
            InvestigationReportOut(
                id=r.id,
                investigation_id=r.investigation_id,
                case_number=inv.case_number if inv else None,
                report_number=r.report_number,
                title=r.title,
                investigator_observations=r.investigator_observations,
                analyst_observations=r.analyst_observations,
                file_size=r.file_size,
                summary_snapshot=r.summary_snapshot,
                generated_by_name=u.full_name if u else None,
                generated_at=r.generated_at,
            )
        )
    return out


@router.get("/reports/{report_id}/download")
def download_pdf_report(
    report_id: int,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    rep = db.query(InvestigationReport).filter(InvestigationReport.id == report_id).first()
    if not rep:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    get_authorized_investigation(db, current_user, rep.investigation_id)

    p = Path(rep.file_path)
    if not p.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report PDF missing from disk.")
    return FileResponse(path=str(p), filename=f"{rep.report_number}.pdf", media_type="application/pdf")


def _serialize_evidence(db: Session, ev: EvidenceFile) -> dict:
    report = db.query(CrimeReport).filter(CrimeReport.id == ev.crime_report_id).first() if ev.crime_report_id else None
    inv = db.query(Investigation).filter(Investigation.id == ev.investigation_id).first() if ev.investigation_id else None
    uploader = db.query(User).filter(User.id == ev.uploaded_by).first() if ev.uploaded_by else None
    is_anon = bool(report and report.is_anonymous)
    return {
        "id": ev.id,
        "investigation_id": ev.investigation_id,
        "case_number": inv.case_number if inv else None,
        "crime_report_id": ev.crime_report_id,
        "report_number": report.report_number if report else None,
        "uploaded_by_name": "Anonymous Citizen" if is_anon else (uploader.full_name if uploader else "System"),
        "source_origin": "citizen_report" if ev.crime_report_id else "investigator_upload",
        "original_filename": ev.original_filename,
        "mime_type": ev.mime_type,
        "file_size": ev.file_size,
        "sha256_hash": ev.sha256_hash,
        "description": ev.description,
        "created_at": ev.created_at,
    }


@router.get("/investigator/evidence")
def list_all_investigator_evidence(
    investigation_id: Optional[int] = None,
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    inv_ids = [i.id for i in query_authorized_investigations(db, current_user).all()]
    if investigation_id is not None:
        get_authorized_investigation(db, current_user, investigation_id)
        rows = (
            db.query(EvidenceFile)
            .filter(EvidenceFile.investigation_id == investigation_id, EvidenceFile.deleted_at.is_(None))
            .order_by(EvidenceFile.created_at.desc())
            .all()
        )
    else:
        rows = (
            db.query(EvidenceFile)
            .filter(
                EvidenceFile.deleted_at.is_(None),
                (EvidenceFile.investigation_id.in_(inv_ids) if inv_ids else False)
                | (EvidenceFile.crime_report_id.isnot(None)),
            )
            .order_by(EvidenceFile.created_at.desc())
            .all()
        )
    return [_serialize_evidence(db, ev) for ev in rows]


@router.get("/investigations/{investigation_id}/evidence")
def list_investigation_evidence(
    investigation_id: int,
    current_user: User = Depends(require_roles("investigator", "analyst")),
    db: Session = Depends(get_db),
):
    get_authorized_investigation(db, current_user, investigation_id)
    rows = (
        db.query(EvidenceFile)
        .filter(EvidenceFile.investigation_id == investigation_id, EvidenceFile.deleted_at.is_(None))
        .order_by(EvidenceFile.created_at.desc())
        .all()
    )
    return [_serialize_evidence(db, ev) for ev in rows]


@router.post("/investigations/{investigation_id}/evidence", status_code=status.HTTP_201_CREATED)
async def upload_investigation_evidence(
    investigation_id: int,
    request: Request,
    file: UploadFile = File(...),
    description: Optional[str] = Form(default=None),
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    inv = get_authorized_investigation(db, current_user, investigation_id)
    orig_name, stored_name, file_path, file_size, sha256_hash, _ = await save_validated_upload(
        file,
        allowed_exts=EVIDENCE_ALLOWED_EXTS,
        subdir=f"evidence/inv_{inv.id}",
    )

    ev = EvidenceFile(
        investigation_id=inv.id,
        uploaded_by=current_user.id,
        original_filename=orig_name,
        stored_filename=stored_name,
        file_path=file_path,
        mime_type=file.content_type or "application/octet-stream",
        file_size=file_size,
        sha256_hash=sha256_hash,
        description=description.strip() if description else "Investigator case evidence attachment",
    )
    db.add(ev)
    db.flush()

    db.add(
        InvestigationNote(
            investigation_id=inv.id,
            author_id=current_user.id,
            note_type="timeline_event",
            title=f"Evidence Added: {orig_name}",
            content=f"Investigator attached case evidence '{orig_name}' (SHA-256: {sha256_hash[:16]}...).",
            event_timestamp=datetime.now(timezone.utc),
        )
    )
    log_audit(
        db,
        action="investigation_evidence_uploaded",
        resource_type="evidence_file",
        resource_id=str(ev.id),
        user=current_user,
        request=request,
        details={"investigation_id": inv.id, "filename": orig_name, "size": file_size},
    )
    db.commit()
    db.refresh(ev)
    return _serialize_evidence(db, ev)
