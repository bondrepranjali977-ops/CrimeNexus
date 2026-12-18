from __future__ import annotations

from typing import Callable, Iterable, Optional, Set

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.auth import Permission, Role, User, UserPermission
from app.models.investigation import Investigation, InvestigationAssignment


ROLE_PERMISSIONS_MAP = {
    "user": [
        "report:create",
        "report:view_own",
        "evidence:upload_own",
        "notification:view_own",
        "profile:manage_own",
    ],
    "investigator": [
        "report:review_incoming",
        "investigation:create",
        "investigation:view_assigned",
        "investigation:update_assigned",
        "dataset:upload",
        "analysis:request",
        "network:view_assigned",
        "report_pdf:generate",
        "notification:view_own",
        "profile:manage_own",
    ],
    "analyst": [
        "investigation:view_assigned",
        "dataset:preprocess",
        "entity:extract_verify",
        "relationship:identify_verify",
        "network:analyze",
        "pattern:detect_verify",
        "analysis_result:submit",
        "notification:view_own",
        "profile:manage_own",
    ],
    "admin": [
        "user:manage",
        "role:manage",
        "permission:manage",
        "investigation:monitor_summary",
        "audit_log:view",
        "system:monitor",
        "datasource:manage",
        "backup:manage",
        "settings:manage",
        "notification:view_own",
        "profile:manage_own",
    ],
}

ALL_PERMISSIONS = [
    ("report:create", "Submit Crime Reports", "citizen_reports", "Allow submitting new crime reports"),
    ("report:view_own", "View Own Crime Reports", "citizen_reports", "Allow viewing own submitted crime reports"),
    ("evidence:upload_own", "Upload Citizen Evidence", "citizen_reports", "Allow uploading evidence files to own reports"),
    ("report:review_incoming", "Review Incoming Citizen Reports", "investigations", "Allow reviewing and linking citizen reports"),
    ("investigation:create", "Create Investigations", "investigations", "Allow creating new investigation cases"),
    ("investigation:view_assigned", "View Assigned Investigations", "investigations", "Allow viewing assigned case details and evidence"),
    ("investigation:update_assigned", "Update Assigned Investigations", "investigations", "Allow updating assigned case metadata and notes"),
    ("investigation:view_confidential_evidence", "View Confidential Evidence Override", "investigations", "Explicit clearance to view confidential case evidence without assignment"),
    ("dataset:upload", "Upload Investigation Datasets", "datasets", "Allow uploading CSV/Excel/PDF investigation datasets"),
    ("dataset:preprocess", "Preprocess Investigation Datasets", "analysis", "Allow running data cleaning and normalization"),
    ("analysis:request", "Request AI Network Analysis", "analysis", "Allow requesting AI/NLP and graph analysis jobs"),
    ("entity:extract_verify", "Extract and Verify Entities", "analysis", "Allow extracting, resolving, and verifying entities"),
    ("relationship:identify_verify", "Identify and Verify Relationships", "analysis", "Allow identifying and verifying evidence-backed relationships"),
    ("network:view_assigned", "View Authorized Network Graph", "network", "Allow viewing interactive network graph for authorized cases"),
    ("network:analyze", "Run Network Graph Algorithms", "network", "Allow computing centrality, communities, and paths"),
    ("pattern:detect_verify", "Detect and Review Suspicious Patterns", "analysis", "Allow running and verifying pattern detection findings"),
    ("analysis_result:submit", "Submit Analytical Findings", "analysis", "Allow submitting formal analytical summaries to investigators"),
    ("report_pdf:generate", "Generate Investigation PDF Reports", "reports", "Allow generating and downloading investigation PDF reports"),
    ("user:manage", "Manage Users", "admin", "Create, edit, activate/deactivate, and reset users"),
    ("role:manage", "Manage Roles", "admin", "View and configure role assignments"),
    ("permission:manage", "Manage Granular Permissions", "admin", "Grant or revoke user permission overrides"),
    ("investigation:monitor_summary", "Monitor Investigation Summaries", "admin", "View system-wide investigation status summaries without confidential evidence"),
    ("audit_log:view", "View Security Audit Logs", "admin", "Inspect platform audit trail and login activity"),
    ("system:monitor", "Monitor System Health", "admin", "Inspect backend, DB, storage, and background job health"),
    ("datasource:manage", "Manage Data Source Configs", "admin", "Configure allowed dataset formats and ingestion rules"),
    ("backup:manage", "Manage System Backups", "admin", "View and trigger database/storage snapshot records"),
    ("settings:manage", "Manage System Settings", "admin", "Configure platform-level operational settings"),
    ("notification:view_own", "View Notifications", "common", "View and acknowledge own notifications"),
    ("profile:manage_own", "Manage Own Profile", "common", "Update permitted profile fields and own password"),
]


def extract_token_from_request(request: Request) -> Optional[str]:
    settings = get_settings()
    cookie_token = request.cookies.get(settings.COOKIE_NAME)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header.split(" ", 1)[1].strip()
    return None


def get_effective_permissions(db: Session, user: User) -> Set[str]:
    perms: Set[str] = set()
    if user.role and user.role.permissions:
        perms.update(p.code for p in user.role.permissions)
    overrides = (
        db.query(UserPermission)
        .options(joinedload(UserPermission.permission))
        .filter(UserPermission.user_id == user.id)
        .all()
    )
    for ov in overrides:
        if ov.permission:
            if ov.is_granted:
                perms.add(ov.permission.code)
            else:
                perms.discard(ov.permission.code)
    return perms


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = extract_token_from_request(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token",
        )
    try:
        user_id = int(payload["sub"])
    except (ValueError, KeyError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed authentication token",
        )

    user = (
        db.query(User)
        .options(joinedload(User.role).joinedload(Role.permissions))
        .filter(User.id == user_id, User.deleted_at.is_(None))
        .first()
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated account no longer exists",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Contact an administrator.",
        )
    return user


def require_roles(*allowed_roles: str) -> Callable[..., User]:
    allowed_set = set(allowed_roles)

    def _dependency(current_user: User = Depends(get_current_user)) -> User:
        role_name = current_user.role.name if current_user.role else ""
        if role_name not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied for role '{role_name}'.",
            )
        return current_user

    return _dependency


def require_permission(permission_code: str) -> Callable[..., User]:
    def _dependency(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        perms = get_effective_permissions(db, current_user)
        if permission_code not in perms:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {permission_code}",
            )
        return current_user

    return _dependency


def get_authorized_investigation(
    db: Session,
    user: User,
    investigation_id: int,
    allow_confidential_override: bool = True,
) -> Investigation:
    inv = (
        db.query(Investigation)
        .filter(Investigation.id == investigation_id, Investigation.deleted_at.is_(None))
        .first()
    )
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investigation not found")

    role_name = user.role.name if user.role else ""
    perms = get_effective_permissions(db, user)

    if role_name == "user":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Citizen accounts cannot access confidential investigation workspaces.",
        )

    if role_name == "admin":
        if allow_confidential_override and "investigation:view_confidential_evidence" in perms:
            return inv
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin role cannot access confidential case evidence without explicit clearance.",
        )

    if role_name == "investigator":
        if inv.lead_investigator_id == user.id or inv.created_by == user.id:
            return inv
        assignment = (
            db.query(InvestigationAssignment)
            .filter(
                InvestigationAssignment.investigation_id == inv.id,
                InvestigationAssignment.user_id == user.id,
                InvestigationAssignment.is_active.is_(True),
            )
            .first()
        )
        if assignment:
            return inv
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this investigation.",
        )

    if role_name == "analyst":
        assignment = (
            db.query(InvestigationAssignment)
            .filter(
                InvestigationAssignment.investigation_id == inv.id,
                InvestigationAssignment.user_id == user.id,
                InvestigationAssignment.is_active.is_(True),
            )
            .first()
        )
        if assignment:
            return inv
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Analyst is not assigned to this investigation.",
        )

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role")


def query_authorized_investigations(db: Session, user: User):
    role_name = user.role.name if user.role else ""
    base_q = db.query(Investigation).filter(Investigation.deleted_at.is_(None))
    if role_name == "investigator":
        assigned_ids = (
            db.query(InvestigationAssignment.investigation_id)
            .filter(
                InvestigationAssignment.user_id == user.id,
                InvestigationAssignment.is_active.is_(True),
            )
        )
        return base_q.filter(
            or_(
                Investigation.lead_investigator_id == user.id,
                Investigation.created_by == user.id,
                Investigation.id.in_(assigned_ids),
            )
        )
    if role_name == "analyst":
        assigned_ids = (
            db.query(InvestigationAssignment.investigation_id)
            .filter(
                InvestigationAssignment.user_id == user.id,
                InvestigationAssignment.is_active.is_(True),
            )
        )
        return base_q.filter(Investigation.id.in_(assigned_ids))
    return base_q
