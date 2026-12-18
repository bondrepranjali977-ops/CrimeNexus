from __future__ import annotations

from typing import Iterable, Optional

from sqlalchemy.orm import Session

from app.models.auth import Role, User
from app.models.system import Notification


def create_notification(
    db: Session,
    *,
    user_id: int,
    title: str,
    message: str,
    category: str = "system",
    link_url: Optional[str] = None,
    related_entity_type: Optional[str] = None,
    related_entity_id: Optional[int] = None,
) -> Notification:
    notif = Notification(
        user_id=user_id,
        title=title,
        message=message,
        category=category,
        link_url=link_url,
        related_entity_type=related_entity_type,
        related_entity_id=related_entity_id,
    )
    db.add(notif)
    return notif


def notify_role(
    db: Session,
    *,
    role_name: str,
    title: str,
    message: str,
    category: str = "workflow",
    link_url: Optional[str] = None,
    related_entity_type: Optional[str] = None,
    related_entity_id: Optional[int] = None,
    exclude_user_ids: Optional[Iterable[int]] = None,
) -> int:
    excluded = set(exclude_user_ids or [])
    users = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name == role_name, User.is_active.is_(True), User.deleted_at.is_(None))
        .all()
    )
    count = 0
    for u in users:
        if u.id in excluded:
            continue
        create_notification(
            db,
            user_id=u.id,
            title=title,
            message=message,
            category=category,
            link_url=link_url,
            related_entity_type=related_entity_type,
            related_entity_id=related_entity_id,
        )
        count += 1
    return count
