from __future__ import annotations

import json
import os
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import text
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rbac import get_effective_permissions, require_roles
from app.core.security import hash_password, login_rate_limiter
from app.models.analysis import AnalysisJob, Entity, Relationship
from app.models.auth import Permission, Role, User, UserPermission
from app.models.investigation import Investigation, InvestigationAssignment, UploadedDataset
from app.models.system import AuditLog, BackupRecord, DataSourceConfig, SupportTicket, SystemSetting
from app.schemas.admin import (
    AdminResetPasswordRequest,
    AdminUserCreate,
    AdminUserUpdate,
    BackupCreateRequest,
    DataSourceConfigUpdate,
    RolePermissionsUpdate,
    SecurityUnlockRequest,
    SystemSettingUpdate,
    UserPermissionOverrideRequest,
)
from app.services.audit import log_audit


router = APIRouter(prefix="/admin", tags=["Administration"])


def _dir_size_bytes(path: Path) -> int:
    if not path.exists():
        return 0
    total = 0
    for root, _, files in os.walk(path):
        for f in files:
            try:
                total += (Path(root) / f).stat().st_size
            except OSError:
                pass
    return total


@router.get("/dashboard")
def admin_dashboard(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    users = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.deleted_at.is_(None))
        .all()
    )
    role_counts = {"user": 0, "investigator": 0, "analyst": 0, "admin": 0}
    for u in users:
        r = u.role.name if u.role else "user"
        role_counts[r] = role_counts.get(r, 0) + 1

    investigations = db.query(Investigation).filter(Investigation.deleted_at.is_(None)).all()
    active_invs = sum(1 for i in investigations if i.status in {"open", "active", "under_analysis", "pending_review"})
    uploaded_records = db.query(UploadedDataset).count()
    completed_analyses = db.query(AnalysisJob).filter(AnalysisJob.status == "completed").count()

    recent_logs = (
        db.query(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .limit(10)
        .all()
    )

    return {
        "stats": {
            "total_users": len(users),
            "total_investigators": role_counts["investigator"],
            "total_analysts": role_counts["analyst"],
            "total_citizens": role_counts["user"],
            "total_admins": role_counts["admin"],
            "total_investigations": len(investigations),
            "active_investigations": active_invs,
            "total_uploaded_datasets": uploaded_records,
            "completed_analyses": completed_analyses,
        },
        "role_distribution": [
            {"name": "Citizens", "value": role_counts["user"]},
            {"name": "Investigators", "value": role_counts["investigator"]},
            {"name": "Analysts", "value": role_counts["analyst"]},
            {"name": "Admins", "value": role_counts["admin"]},
        ],
        "recent_activity": [
            {
                "id": l.id,
                "actor_email": l.actor_email,
                "actor_role": l.actor_role,
                "action": l.action,
                "resource_type": l.resource_type,
                "status": l.status,
                "created_at": l.created_at,
            }
            for l in recent_logs
        ],
    }


@router.get("/users")
def list_users(
    role: Optional[str] = None,
    search: Optional[str] = None,
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = (
        db.query(User)
        .options(joinedload(User.role).joinedload(Role.permissions))
        .filter(User.deleted_at.is_(None))
    )
    if role:
        q = q.join(Role, User.role_id == Role.id).filter(Role.name == role)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter((User.full_name.ilike(term)) | (User.email.ilike(term)))

    users = q.order_by(User.id.asc()).all()
    assign_counts = {}
    for a in db.query(InvestigationAssignment).filter(InvestigationAssignment.is_active.is_(True)).all():
        assign_counts[a.user_id] = assign_counts.get(a.user_id, 0) + 1

    return [
        {
            "id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role.name if u.role else "user",
            "role_display": u.role.display_name if u.role else "Citizen User",
            "phone": u.phone,
            "badge_number": u.badge_number,
            "department": u.department,
            "is_active": u.is_active,
            "failed_login_attempts": u.failed_login_attempts or 0,
            "assigned_cases_count": assign_counts.get(u.id, 0),
            "last_login_at": u.last_login_at,
            "permissions": sorted(get_effective_permissions(db, u)),
            "created_at": u.created_at,
        }
        for u in users
    ]


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(
    payload: AdminUserCreate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    email_lower = payload.email.lower().strip()
    if db.query(User).filter(User.email == email_lower).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    role = db.query(Role).filter(Role.name == payload.role_name).first()
    if not role:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role specified.")

    user = User(
        email=email_lower,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role_id=role.id,
        phone=payload.phone.strip() if payload.phone else None,
        badge_number=payload.badge_number.strip() if payload.badge_number else None,
        department=payload.department.strip() if payload.department else None,
        is_active=payload.is_active,
        is_verified=True,
    )
    db.add(user)
    db.flush()

    log_audit(
        db,
        action="user_created",
        resource_type="user",
        resource_id=str(user.id),
        user=current_user,
        request=request,
        details={"created_email": user.email, "role": role.name},
    )
    db.commit()
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "role": role.name, "is_active": user.is_active}


@router.patch("/users/{user_id}")
def update_user(
    user_id: int,
    payload: AdminUserUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    user = db.query(User).options(joinedload(User.role)).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    old_role = user.role.name if user.role else None
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        user.phone = payload.phone.strip()
    if payload.badge_number is not None:
        user.badge_number = payload.badge_number.strip()
    if payload.department is not None:
        user.department = payload.department.strip()
    if payload.is_active is not None:
        if user.id == current_user.id and not payload.is_active:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot deactivate your own admin account.")
        user.is_active = payload.is_active

    if payload.role_name is not None and payload.role_name != old_role:
        new_role = db.query(Role).filter(Role.name == payload.role_name).first()
        if not new_role:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role.")
        user.role_id = new_role.id
        log_audit(
            db,
            action="user_role_changed",
            resource_type="user",
            resource_id=str(user.id),
            user=current_user,
            request=request,
            details={"old_role": old_role, "new_role": new_role.name},
        )
    else:
        log_audit(
            db,
            action="user_updated",
            resource_type="user",
            resource_id=str(user.id),
            user=current_user,
            request=request,
            details={"is_active": user.is_active},
        )

    db.commit()
    db.refresh(user)
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "is_active": user.is_active}


@router.post("/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: int,
    payload: AdminResetPasswordRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.password_hash = hash_password(payload.new_password)
    user.failed_login_attempts = 0
    log_audit(
        db,
        action="admin_password_reset",
        resource_type="user",
        resource_id=str(user.id),
        user=current_user,
        request=request,
        details={"target_email": user.email},
    )
    db.commit()
    return {"message": f"Password reset successfully for {user.email}."}


@router.post("/users/{user_id}/permissions")
def set_user_permission_override(
    user_id: int,
    payload: UserPermissionOverrideRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    perm = db.query(Permission).filter(Permission.code == payload.permission_code).first()
    if not user or not perm:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User or permission not found.")

    override = (
        db.query(UserPermission)
        .filter(UserPermission.user_id == user.id, UserPermission.permission_id == perm.id)
        .first()
    )
    if override:
        override.is_granted = payload.is_granted
        override.granted_by = current_user.id
    else:
        db.add(
            UserPermission(
                user_id=user.id,
                permission_id=perm.id,
                is_granted=payload.is_granted,
                granted_by=current_user.id,
            )
        )

    log_audit(
        db,
        action="permission_override_updated",
        resource_type="user_permission",
        resource_id=str(user.id),
        user=current_user,
        request=request,
        details={"permission_code": perm.code, "is_granted": payload.is_granted},
    )
    db.commit()
    return {"user_id": user.id, "permission_code": perm.code, "is_granted": payload.is_granted}


@router.get("/roles")
def list_roles_and_permissions(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    roles = db.query(Role).options(joinedload(Role.permissions)).order_by(Role.id.asc()).all()
    all_perms = db.query(Permission).order_by(Permission.module.asc(), Permission.code.asc()).all()
    return {
        "roles": [
            {
                "id": r.id,
                "name": r.name,
                "display_name": r.display_name,
                "description": r.description,
                "user_count": db.query(User).filter(User.role_id == r.id, User.deleted_at.is_(None)).count(),
                "permissions": [p.code for p in r.permissions],
            }
            for r in roles
        ],
        "permissions": [
            {
                "id": p.id,
                "code": p.code,
                "name": p.name,
                "module": p.module,
                "description": p.description,
            }
            for p in all_perms
        ],
    }


@router.put("/roles/{role_id}/permissions")
def update_role_permissions(
    role_id: int,
    payload: RolePermissionsUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    role = db.query(Role).options(joinedload(Role.permissions)).filter(Role.id == role_id).first()
    if not role:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found.")

    requested = set(payload.permission_codes)
    if role.name == "admin":
        # Safeguard core admin governance capabilities so admin cannot lock itself out
        requested.update({"user:manage", "role:manage", "permission:manage", "settings:manage"})

    perms = db.query(Permission).filter(Permission.code.in_(requested)).all()
    if len(perms) != len(requested):
        found_codes = {p.code for p in perms}
        missing = sorted(requested - found_codes)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown permission code(s): {', '.join(missing)}",
        )

    role.permissions = perms
    log_audit(
        db,
        action="role_permissions_updated",
        resource_type="role",
        resource_id=str(role.id),
        user=current_user,
        request=request,
        details={"role": role.name, "permission_count": len(perms)},
    )
    db.commit()
    return {"id": role.id, "name": role.name, "permissions": sorted(p.code for p in perms)}


@router.get("/security")
def security_management_overview(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    active_locks = login_rate_limiter.list_locks()
    flagged_users = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(
            User.deleted_at.is_(None),
            ((User.failed_login_attempts > 0) | (User.is_active.is_(False))),
        )
        .order_by(User.failed_login_attempts.desc())
        .all()
    )
    sec_actions = [
        "login_failed",
        "login_rate_limited",
        "login_blocked_inactive",
        "admin_password_reset",
        "permission_override_updated",
        "role_permissions_updated",
        "security_lock_cleared",
        "user_role_changed",
    ]
    sec_logs = (
        db.query(AuditLog)
        .filter(AuditLog.action.in_(sec_actions))
        .order_by(AuditLog.created_at.desc())
        .limit(40)
        .all()
    )
    sec_settings = (
        db.query(SystemSetting)
        .filter(SystemSetting.category == "security")
        .order_by(SystemSetting.key.asc())
        .all()
    )
    return {
        "policy": {
            "jwt_algorithm": settings.JWT_ALGORITHM,
            "access_token_expire_minutes": settings.ACCESS_TOKEN_EXPIRE_MINUTES,
            "remember_me_expire_minutes": settings.REMEMBER_ME_EXPIRE_MINUTES,
            "login_rate_limit_max_attempts": settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
            "login_rate_limit_window_seconds": settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
            "cookie_httponly": True,
            "cookie_samesite": settings.COOKIE_SAMESITE,
        },
        "active_rate_limits": active_locks,
        "flagged_accounts": [
            {
                "id": u.id,
                "email": u.email,
                "full_name": u.full_name,
                "role": u.role.name if u.role else "user",
                "is_active": u.is_active,
                "failed_login_attempts": u.failed_login_attempts or 0,
                "last_login_at": u.last_login_at,
            }
            for u in flagged_users
        ],
        "security_settings": [
            {"key": s.key, "value": s.value, "description": s.description}
            for s in sec_settings
        ],
        "recent_security_events": [
            {
                "id": l.id,
                "actor_email": l.actor_email,
                "actor_role": l.actor_role,
                "action": l.action,
                "status": l.status,
                "ip_address": l.ip_address,
                "details": l.details,
                "created_at": l.created_at,
            }
            for l in sec_logs
        ],
    }


@router.post("/security/unlock")
def unlock_security_account(
    payload: SecurityUnlockRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = payload.target.strip()
    cleared_locks = login_rate_limiter.unlock_by_email_or_key(target)
    email_part = target.split(":", 1)[-1].lower()
    user = db.query(User).filter(User.email == email_part, User.deleted_at.is_(None)).first()
    if user:
        user.failed_login_attempts = 0
    log_audit(
        db,
        action="security_lock_cleared",
        resource_type="security",
        resource_id=target,
        user=current_user,
        request=request,
        details={"cleared_rate_limits": cleared_locks, "reset_user_counter": bool(user)},
    )
    db.commit()
    return {
        "message": f"Cleared {cleared_locks} active lock(s) for '{target}'.",
        "cleared_locks": cleared_locks,
    }


@router.get("/investigations")
def monitor_investigations_summary(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """
    Summary-only monitoring endpoint for Admins.
    Explicitly omits confidential case evidence, raw records, and witness details.
    """
    invs = (
        db.query(Investigation)
        .filter(Investigation.deleted_at.is_(None))
        .order_by(Investigation.updated_at.desc())
        .all()
    )
    out = []
    for inv in invs:
        lead = db.query(User).filter(User.id == inv.lead_investigator_id).first() if inv.lead_investigator_id else None
        out.append(
            {
                "id": inv.id,
                "case_number": inv.case_number,
                "title": inv.title,
                "crime_category": inv.crime_category,
                "priority": inv.priority,
                "status": inv.status,
                "is_confidential": inv.is_confidential,
                "lead_investigator_name": lead.full_name if lead else "Unassigned",
                "dataset_count": db.query(UploadedDataset).filter(UploadedDataset.investigation_id == inv.id).count(),
                "analysis_job_count": db.query(AnalysisJob).filter(AnalysisJob.investigation_id == inv.id).count(),
                "created_at": inv.created_at,
                "updated_at": inv.updated_at,
            }
        )
    return out


@router.get("/audit-logs")
def list_audit_logs(
    action: Optional[str] = None,
    status_filter: Optional[str] = None,
    limit: int = 100,
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action.ilike(f"%{action.strip()}%"))
    if status_filter:
        q = q.filter(AuditLog.status == status_filter)
    rows = q.order_by(AuditLog.created_at.desc()).limit(min(limit, 300)).all()
    return [
        {
            "id": l.id,
            "actor_user_id": l.actor_user_id,
            "actor_email": l.actor_email,
            "actor_role": l.actor_role,
            "action": l.action,
            "resource_type": l.resource_type,
            "resource_id": l.resource_id,
            "status": l.status,
            "ip_address": l.ip_address,
            "details": l.details,
            "created_at": l.created_at,
        }
        for l in rows
    ]


@router.get("/system")
def system_health_and_monitoring(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    db_ok = False
    db_dialect = db.bind.dialect.name if db.bind else "unknown"
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    jobs = db.query(AnalysisJob).all()
    upload_bytes = _dir_size_bytes(Path(settings.UPLOAD_DIR))
    report_bytes = _dir_size_bytes(Path(settings.REPORT_DIR))

    return {
        "backend_status": "healthy",
        "database_status": "connected" if db_ok else "error",
        "database_engine": db_dialect,
        "environment": settings.APP_ENV,
        "processing_tasks": {
            "total": len(jobs),
            "queued_or_running": sum(1 for j in jobs if j.status not in {"completed", "failed"}),
            "completed": sum(1 for j in jobs if j.status == "completed"),
            "failed": sum(1 for j in jobs if j.status == "failed"),
        },
        "storage": {
            "uploads_bytes": upload_bytes,
            "reports_bytes": report_bytes,
            "total_bytes": upload_bytes + report_bytes,
            "max_upload_size_mb": settings.MAX_UPLOAD_SIZE_MB,
        },
    }


@router.get("/data-sources")
def list_data_source_configs(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return [
        {
            "id": d.id,
            "name": d.name,
            "source_type": d.source_type,
            "accepted_formats": d.accepted_formats,
            "max_file_size_mb": d.max_file_size_mb,
            "is_enabled": d.is_enabled,
            "description": d.description,
            "updated_at": d.updated_at,
        }
        for d in db.query(DataSourceConfig).order_by(DataSourceConfig.id.asc()).all()
    ]


@router.patch("/data-sources/{source_id}")
def update_data_source_config(
    source_id: int,
    payload: DataSourceConfigUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cfg = db.query(DataSourceConfig).filter(DataSourceConfig.id == source_id).first()
    if not cfg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Data source config not found.")
    if payload.is_enabled is not None:
        cfg.is_enabled = payload.is_enabled
    if payload.max_file_size_mb is not None:
        cfg.max_file_size_mb = payload.max_file_size_mb
    if payload.accepted_formats is not None:
        cfg.accepted_formats = payload.accepted_formats.strip()
    if payload.description is not None:
        cfg.description = payload.description.strip()

    log_audit(
        db,
        action="data_source_config_updated",
        resource_type="data_source_config",
        resource_id=str(cfg.id),
        user=current_user,
        request=request,
    )
    db.commit()
    return {"id": cfg.id, "name": cfg.name, "is_enabled": cfg.is_enabled, "max_file_size_mb": cfg.max_file_size_mb}


@router.get("/backups")
def list_backups(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(BackupRecord).order_by(BackupRecord.created_at.desc()).all()
    return [
        {
            "id": b.id,
            "backup_name": b.backup_name,
            "backup_type": b.backup_type,
            "status": b.status,
            "storage_location": b.storage_location,
            "size_bytes": b.size_bytes,
            "notes": b.notes,
            "created_at": b.created_at,
        }
        for b in rows
    ]


@router.post("/backups", status_code=status.HTTP_201_CREATED)
def create_backup_snapshot(
    payload: BackupCreateRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    settings.ensure_storage_dirs()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    raw_name = (payload.backup_name or f"crimenexus_snapshot_{ts}").strip()
    safe_name = "".join(c if (c.isalnum() or c in {"_", "-"}) else "_" for c in raw_name)
    zip_path = Path(settings.BACKUP_DIR) / f"{safe_name}.zip"

    # Build sanitized administrative snapshot JSON archive (excludes password hashes & reset tokens)
    snapshot = {
        "backup_name": safe_name,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "generated_by": current_user.email,
        "summary": {
            "users_count": db.query(User).filter(User.deleted_at.is_(None)).count(),
            "investigations_count": db.query(Investigation).filter(Investigation.deleted_at.is_(None)).count(),
            "datasets_count": db.query(UploadedDataset).count(),
            "entities_count": db.query(Entity).count(),
            "relationships_count": db.query(Relationship).count(),
            "support_tickets_count": db.query(SupportTicket).count(),
        },
        "system_settings": [
            {"key": s.key, "value": s.value, "category": s.category}
            for s in db.query(SystemSetting).all()
        ],
        "data_source_configs": [
            {
                "name": d.name,
                "source_type": d.source_type,
                "accepted_formats": d.accepted_formats,
                "max_file_size_mb": d.max_file_size_mb,
                "is_enabled": d.is_enabled,
            }
            for d in db.query(DataSourceConfig).all()
        ],
        "investigations": [
            {
                "case_number": i.case_number,
                "title": i.title,
                "crime_category": i.crime_category,
                "priority": i.priority,
                "status": i.status,
            }
            for i in db.query(Investigation).filter(Investigation.deleted_at.is_(None)).all()
        ],
        "recent_audit_logs": [
            {
                "id": l.id,
                "actor_email": l.actor_email,
                "action": l.action,
                "resource_type": l.resource_type,
                "status": l.status,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(250).all()
        ],
    }

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("snapshot_metadata.json", json.dumps(snapshot, indent=2))

    size_bytes = zip_path.stat().st_size
    rec = BackupRecord(
        backup_name=safe_name,
        backup_type="manual_snapshot",
        status="completed",
        storage_location=str(zip_path),
        size_bytes=size_bytes,
        initiated_by=current_user.id,
        notes=payload.notes or "Sanitized configuration, case metadata, and audit snapshot archive.",
    )
    db.add(rec)
    log_audit(
        db,
        action="backup_snapshot_created",
        resource_type="backup",
        resource_id=safe_name,
        user=current_user,
        request=request,
        details={"size_bytes": size_bytes},
    )
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "backup_name": rec.backup_name,
        "status": rec.status,
        "storage_location": rec.storage_location,
        "size_bytes": rec.size_bytes,
        "created_at": rec.created_at,
    }


@router.get("/backups/{backup_id}/download")
def download_backup_snapshot(
    backup_id: int,
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rec = db.query(BackupRecord).filter(BackupRecord.id == backup_id).first()
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Backup record not found.")
    p = Path(rec.storage_location)
    if not p.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Backup archive file does not exist on disk.")
    return FileResponse(path=str(p), filename=p.name, media_type="application/zip")


@router.get("/settings")
def list_system_settings(
    _current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return [
        {
            "id": s.id,
            "key": s.key,
            "value": s.value,
            "description": s.description,
            "category": s.category,
            "updated_at": s.updated_at,
        }
        for s in db.query(SystemSetting).order_by(SystemSetting.category.asc(), SystemSetting.key.asc()).all()
    ]


@router.patch("/settings/{setting_key}")
def update_system_setting(
    setting_key: str,
    payload: SystemSettingUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    s = db.query(SystemSetting).filter(SystemSetting.key == setting_key).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Setting not found.")
    s.value = payload.value.strip()
    s.updated_by = current_user.id
    log_audit(
        db,
        action="system_setting_updated",
        resource_type="system_setting",
        resource_id=s.key,
        user=current_user,
        request=request,
        details={"value": s.value},
    )
    db.commit()
    return {"key": s.key, "value": s.value}
