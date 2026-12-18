from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import Request
from sqlalchemy.orm import Session

from app.models.auth import User
from app.models.system import AuditLog


def log_audit(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    status: str = "success",
    user: Optional[User] = None,
    actor_email: Optional[str] = None,
    actor_role: Optional[str] = None,
    request: Optional[Request] = None,
    details: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    if request is not None:
        ip_address = request.client.host if request.client else None
        user_agent = (request.headers.get("user-agent") or "")[:250] or None

    entry = AuditLog(
        actor_user_id=user.id if user else None,
        actor_email=actor_email or (user.email if user else None),
        actor_role=actor_role or (user.role.name if user and user.role else None),
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id) if resource_id is not None else None,
        status=status,
        ip_address=ip_address,
        user_agent=user_agent,
        details=details or {},
    )
    db.add(entry)
    return entry
