from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.rbac import get_authorized_investigation, get_current_user, require_roles
from app.models.auth import User
from app.models.investigation import (
    CrimeReport,
    EvidenceFile,
    Investigation,
    InvestigationAssignment,
    InvestigationNote,
)
from app.models.system import Notification, SupportTicket
from app.schemas.reports import (
    CrimeReportCreate,
    CrimeReportOut,
    CrimeReportReviewRequest,
    EvidenceFileOut,
    SupportTicketCreate,
    SupportTicketOut,
)
from app.services.audit import log_audit
from app.services.file_storage import EVIDENCE_ALLOWED_EXTS, save_validated_upload
from app.services.notifications import create_notification, notify_role


router = APIRouter(tags=["Crime Reports & Citizen Evidence"])


def _serialize_report(db: Session, r: CrimeReport, *, mask_anonymous: bool = False) -> CrimeReportOut:
    reporter = None if (mask_anonymous and r.is_anonymous) else db.query(User).filter(User.id == r.reporter_id).first()
    linked_case = (
        db.query(Investigation).filter(Investigation.id == r.linked_investigation_id).first()
        if r.linked_investigation_id
        else None
    )
    files = [
        EvidenceFileOut(
            id=f.id,
            original_filename=f.original_filename,
            mime_type=f.mime_type,
            file_size=f.file_size,
            sha256_hash=f.sha256_hash,
            description=f.description,
            created_at=f.created_at,
        )
        for f in (r.evidence_files or [])
        if f.deleted_at is None
    ]
    return CrimeReportOut(
        id=r.id,
        report_number=r.report_number,
        reporter_id=None if (mask_anonymous and r.is_anonymous) else r.reporter_id,
        reporter_name="Anonymous Citizen" if (mask_anonymous and r.is_anonymous) else (reporter.full_name if reporter else None),
        title=r.title,
        crime_category=r.crime_category,
        incident_date=r.incident_date,
        incident_time=r.incident_time,
        location=r.location,
        description=r.description,
        people_involved=r.people_involved,
        supporting_info=r.supporting_info,
        contact_info=None if (mask_anonymous and r.is_anonymous) else r.contact_info,
        is_anonymous=bool(r.is_anonymous),
        status=r.status,
        rejection_reason=r.rejection_reason,
        verification_notes=r.verification_notes,
        linked_investigation_id=r.linked_investigation_id,
        linked_case_number=linked_case.case_number if linked_case else None,
        evidence_files=files,
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


@router.get("/citizen/dashboard")
def citizen_dashboard(
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    reports = (
        db.query(CrimeReport)
        .options(joinedload(CrimeReport.evidence_files))
        .filter(CrimeReport.reporter_id == current_user.id, CrimeReport.deleted_at.is_(None))
        .order_by(CrimeReport.created_at.desc())
        .all()
    )
    total = len(reports)
    pending = sum(1 for r in reports if r.status in {"submitted", "additional_info_required"})
    under_review = sum(1 for r in reports if r.status in {"under_review", "accepted_for_investigation"})
    resolved = sum(1 for r in reports if r.status in {"closed", "rejected"})

    notifications = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(8)
        .all()
    )
    return {
        "stats": {
            "total_reports": total,
            "pending_reports": pending,
            "under_review_reports": under_review,
            "resolved_closed_reports": resolved,
        },
        "recent_reports": [_serialize_report(db, r) for r in reports[:5]],
        "recent_notifications": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "is_read": n.is_read,
                "created_at": n.created_at,
            }
            for n in notifications
        ],
    }


@router.post("/citizen/reports", response_model=CrimeReportOut, status_code=status.HTTP_201_CREATED)
def create_crime_report(
    payload: CrimeReportCreate,
    request: Request,
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    count = db.query(CrimeReport).count() + 1
    prefix = "TIP" if payload.is_anonymous else "RPT"
    report_number = f"{prefix}-{datetime.now(timezone.utc).year}-{count:04d}"

    report = CrimeReport(
        report_number=report_number,
        reporter_id=current_user.id,
        title=payload.title.strip(),
        crime_category=payload.crime_category.strip(),
        incident_date=payload.incident_date,
        incident_time=payload.incident_time.strip() if payload.incident_time else None,
        location=payload.location.strip(),
        description=payload.description.strip(),
        people_involved=payload.people_involved.strip() if payload.people_involved else None,
        supporting_info=payload.supporting_info.strip() if payload.supporting_info else None,
        contact_info=None if payload.is_anonymous else (payload.contact_info.strip() if payload.contact_info else None),
        is_anonymous=payload.is_anonymous,
        status="submitted",
    )
    db.add(report)
    db.flush()

    notify_role(
        db,
        role_name="investigator",
        title=f"New {'Anonymous Tip' if payload.is_anonymous else 'Citizen Report'}: {report.report_number}",
        message=f"'{report.title}' ({report.crime_category}) submitted from {report.location}.",
        category="report",
        link_url="/investigator/reports",
        related_entity_type="crime_report",
        related_entity_id=report.id,
    )
    log_audit(
        db,
        action="anonymous_tip_submitted" if payload.is_anonymous else "crime_report_submitted",
        resource_type="crime_report",
        resource_id=str(report.id),
        user=current_user,
        request=request,
        details={"report_number": report.report_number, "category": report.crime_category, "is_anonymous": payload.is_anonymous},
    )
    db.commit()
    db.refresh(report)
    return _serialize_report(db, report)


@router.get("/citizen/reports", response_model=List[CrimeReportOut])
def list_my_reports(
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    q = (
        db.query(CrimeReport)
        .options(joinedload(CrimeReport.evidence_files))
        .filter(CrimeReport.reporter_id == current_user.id, CrimeReport.deleted_at.is_(None))
    )
    if status_filter:
        q = q.filter(CrimeReport.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            (CrimeReport.title.ilike(term))
            | (CrimeReport.report_number.ilike(term))
            | (CrimeReport.location.ilike(term))
        )
    reports = q.order_by(CrimeReport.created_at.desc()).all()
    return [_serialize_report(db, r) for r in reports]


@router.get("/citizen/reports/{report_id}", response_model=CrimeReportOut)
def get_my_report_detail(
    report_id: int,
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    report = (
        db.query(CrimeReport)
        .options(joinedload(CrimeReport.evidence_files))
        .filter(CrimeReport.id == report_id, CrimeReport.deleted_at.is_(None))
        .first()
    )
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    if report.reporter_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access another citizen's report.",
        )
    return _serialize_report(db, report)


@router.post("/citizen/reports/{report_id}/evidence", response_model=EvidenceFileOut, status_code=status.HTTP_201_CREATED)
async def upload_report_evidence(
    report_id: int,
    request: Request,
    file: UploadFile = File(...),
    description: Optional[str] = Form(default=None),
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    report = db.query(CrimeReport).filter(CrimeReport.id == report_id, CrimeReport.deleted_at.is_(None)).first()
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    if report.reporter_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot upload evidence to another user's report.")

    orig_name, stored_name, file_path, file_size, sha256_hash, _ = await save_validated_upload(
        file,
        allowed_exts=EVIDENCE_ALLOWED_EXTS,
        subdir=f"evidence/report_{report.id}",
    )

    ev = EvidenceFile(
        crime_report_id=report.id,
        uploaded_by=current_user.id,
        original_filename=orig_name,
        stored_filename=stored_name,
        file_path=file_path,
        mime_type=file.content_type or "application/octet-stream",
        file_size=file_size,
        sha256_hash=sha256_hash,
        description=description.strip() if description else None,
    )
    db.add(ev)
    db.flush()

    log_audit(
        db,
        action="evidence_uploaded",
        resource_type="evidence_file",
        resource_id=str(ev.id),
        user=current_user,
        request=request,
        details={"report_id": report.id, "filename": orig_name, "size": file_size},
    )
    db.commit()
    db.refresh(ev)
    return EvidenceFileOut(
        id=ev.id,
        original_filename=ev.original_filename,
        mime_type=ev.mime_type,
        file_size=ev.file_size,
        sha256_hash=ev.sha256_hash,
        description=ev.description,
        created_at=ev.created_at,
    )


@router.get("/evidence/{evidence_id}/download")
def download_evidence_file(
    evidence_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ev = db.query(EvidenceFile).filter(EvidenceFile.id == evidence_id, EvidenceFile.deleted_at.is_(None)).first()
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evidence file not found.")

    role_name = current_user.role.name if current_user.role else ""
    if role_name == "user":
        if ev.uploaded_by != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
    elif role_name == "investigator":
        if ev.investigation_id:
            get_authorized_investigation(db, current_user, ev.investigation_id)
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to citizen evidence file.")

    p = Path(ev.file_path)
    if not p.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File missing from storage.")
    return FileResponse(path=str(p), filename=ev.original_filename, media_type=ev.mime_type)


@router.get("/investigator/incoming-reports", response_model=List[CrimeReportOut])
def list_incoming_reports(
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    _current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    q = (
        db.query(CrimeReport)
        .options(joinedload(CrimeReport.evidence_files))
        .filter(CrimeReport.deleted_at.is_(None))
    )
    if status_filter:
        q = q.filter(CrimeReport.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            (CrimeReport.title.ilike(term))
            | (CrimeReport.report_number.ilike(term))
            | (CrimeReport.location.ilike(term))
        )
    reports = q.order_by(CrimeReport.created_at.desc()).all()
    return [_serialize_report(db, r, mask_anonymous=True) for r in reports]


@router.post("/investigator/incoming-reports/{report_id}/review", response_model=CrimeReportOut)
def review_incoming_report(
    report_id: int,
    payload: CrimeReportReviewRequest,
    request: Request,
    current_user: User = Depends(require_roles("investigator")),
    db: Session = Depends(get_db),
):
    report = (
        db.query(CrimeReport)
        .options(joinedload(CrimeReport.evidence_files))
        .filter(CrimeReport.id == report_id, CrimeReport.deleted_at.is_(None))
        .first()
    )
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Crime report not found.")

    if payload.verification_notes:
        report.verification_notes = payload.verification_notes.strip()
    report.reviewed_by = current_user.id

    notif_title = f"Report {report.report_number} Updated"
    notif_msg = f"Status changed for '{report.title}'."

    if payload.action == "under_review":
        report.status = "under_review"
        notif_msg = f"Your report '{report.title}' is now Under Review by an investigator."
    elif payload.action == "request_info":
        report.status = "additional_info_required"
        notif_msg = (
            f"Additional information requested for '{report.title}': "
            f"{payload.verification_notes or 'Please review investigator notes.'}"
        )
    elif payload.action == "reject":
        if not payload.rejection_reason:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Rejection reason is required.")
        report.status = "rejected"
        report.rejection_reason = payload.rejection_reason.strip()
        notif_msg = f"Your report '{report.title}' was closed/rejected: {report.rejection_reason}"
    elif payload.action == "close":
        report.status = "closed"
        notif_msg = f"Your report '{report.title}' has been marked Closed."
    elif payload.action in {"accept", "link_case"}:
        target_inv: Optional[Investigation] = None
        if payload.create_new_investigation:
            inv_count = db.query(Investigation).count() + 1
            case_num = f"CNX-{datetime.now(timezone.utc).year}-{inv_count:04d}"
            target_inv = Investigation(
                case_number=case_num,
                title=f"Case from {report.report_number}: {report.title[:120]}",
                description=report.description,
                crime_category=report.crime_category,
                incident_location=report.location,
                incident_date=report.incident_date,
                priority=payload.new_case_priority,
                status="active",
                lead_investigator_id=current_user.id,
                created_by=current_user.id,
            )
            db.add(target_inv)
            db.flush()
            db.add(
                InvestigationAssignment(
                    investigation_id=target_inv.id,
                    user_id=current_user.id,
                    assignment_role="investigator",
                    assigned_by=current_user.id,
                )
            )
            db.add(
                InvestigationNote(
                    investigation_id=target_inv.id,
                    author_id=current_user.id,
                    note_type="timeline_event",
                    title="Case Opened from Citizen Report",
                    content=f"Linked report {report.report_number} submitted by citizen.",
                    event_timestamp=datetime.now(timezone.utc),
                )
            )
        elif payload.linked_investigation_id:
            target_inv = get_authorized_investigation(db, current_user, payload.linked_investigation_id)

        if target_inv:
            report.linked_investigation_id = target_inv.id
            for ev in report.evidence_files:
                ev.investigation_id = target_inv.id
        report.status = "accepted_for_investigation"
        notif_title = f"Report Accepted: {report.report_number}"
        notif_msg = (
            f"Your report '{report.title}' has been Accepted for Investigation"
            + (f" (Linked Case: {target_inv.case_number})." if target_inv else ".")
        )

    create_notification(
        db,
        user_id=report.reporter_id,
        title=notif_title,
        message=notif_msg,
        category="report_status",
        link_url=f"/user/reports/{report.id}",
        related_entity_type="crime_report",
        related_entity_id=report.id,
    )
    log_audit(
        db,
        action=f"crime_report_{payload.action}",
        resource_type="crime_report",
        resource_id=str(report.id),
        user=current_user,
        request=request,
        details={
            "new_status": report.status,
            "linked_investigation_id": report.linked_investigation_id,
        },
    )
    db.commit()
    db.refresh(report)
    return _serialize_report(db, report, mask_anonymous=True)


@router.get("/citizen/support", response_model=List[SupportTicketOut])
def list_citizen_support_tickets(
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(SupportTicket)
        .filter(SupportTicket.user_id == current_user.id)
        .order_by(SupportTicket.created_at.desc())
        .all()
    )
    return [
        SupportTicketOut(
            id=t.id,
            ticket_number=t.ticket_number,
            subject=t.subject,
            category=t.category,
            message=t.message,
            status=t.status,
            admin_reply=t.admin_reply,
            created_at=t.created_at,
            updated_at=t.updated_at,
        )
        for t in rows
    ]


@router.post("/citizen/support", response_model=SupportTicketOut, status_code=status.HTTP_201_CREATED)
def create_citizen_support_ticket(
    payload: SupportTicketCreate,
    request: Request,
    current_user: User = Depends(require_roles("user")),
    db: Session = Depends(get_db),
):
    count = db.query(SupportTicket).count() + 1
    ticket_num = f"SUP-{datetime.now(timezone.utc).year}-{count:04d}"
    t = SupportTicket(
        ticket_number=ticket_num,
        user_id=current_user.id,
        subject=payload.subject.strip(),
        category=payload.category.strip(),
        message=payload.message.strip(),
        status="open",
    )
    db.add(t)
    db.flush()

    notify_role(
        db,
        role_name="admin",
        title=f"Citizen Support Inquiry: {ticket_num}",
        message=f"'{t.subject}' submitted via Help & Support.",
        category="support",
        link_url="/admin/audit-logs",
        related_entity_type="support_ticket",
        related_entity_id=t.id,
    )
    log_audit(
        db,
        action="support_ticket_created",
        resource_type="support_ticket",
        resource_id=str(t.id),
        user=current_user,
        request=request,
        details={"ticket_number": ticket_num, "category": t.category},
    )
    db.commit()
    db.refresh(t)
    return SupportTicketOut(
        id=t.id,
        ticket_number=t.ticket_number,
        subject=t.subject,
        category=t.category,
        message=t.message,
        status=t.status,
        admin_reply=t.admin_reply,
        created_at=t.created_at,
        updated_at=t.updated_at,
    )
