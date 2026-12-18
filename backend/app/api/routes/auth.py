from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rbac import get_current_user, get_effective_permissions
from app.core.security import (
    create_access_token,
    generate_reset_token,
    hash_password,
    hash_reset_token,
    login_rate_limiter,
    verify_password,
)
from app.models.auth import PasswordResetToken, Role, User
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LoginResponse,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserSummary,
)
from app.services.audit import log_audit


router = APIRouter(prefix="/auth", tags=["Authentication"])

ROLE_REDIRECTS: Dict[str, str] = {
    "user": "/user/dashboard",
    "investigator": "/investigator/dashboard",
    "analyst": "/analyst/dashboard",
    "admin": "/admin/dashboard",
}


def _to_user_summary(db: Session, user: User) -> UserSummary:
    perms = sorted(get_effective_permissions(db, user))
    return UserSummary(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name if user.role else "user",
        role_display=user.role.display_name if user.role else "Citizen User",
        phone=user.phone,
        badge_number=user.badge_number,
        department=user.department,
        is_active=user.is_active,
        permissions=perms,
        last_login_at=user.last_login_at,
        created_at=user.created_at,
    )


@router.post("/register", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
def register_citizen(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    email_lower = payload.email.lower().strip()
    existing = db.query(User).filter(User.email == email_lower).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    citizen_role = (
        db.query(Role)
        .options(joinedload(Role.permissions))
        .filter(Role.name == "user")
        .first()
    )
    if not citizen_role:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Citizen role is not initialized.",
        )

    user = User(
        email=email_lower,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role_id=citizen_role.id,
        phone=payload.phone.strip() if payload.phone else None,
        department="Public Portal",
        is_active=True,
        is_verified=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()

    token, expires_at = create_access_token(user_id=user.id, role_name="user", remember_me=False)
    max_age = int((expires_at - datetime.now(timezone.utc)).total_seconds())
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=max_age,
        path="/",
    )

    log_audit(
        db,
        action="user_registered",
        resource_type="user",
        resource_id=str(user.id),
        user=user,
        status="success",
        request=request,
        details={"role": "user"},
    )
    db.commit()
    db.refresh(user)
    return LoginResponse(
        user=_to_user_summary(db, user),
        redirect_to="/user/dashboard",
        message="Citizen account registered successfully.",
    )


@router.post("/login", response_model=LoginResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    email_lower = payload.email.lower().strip()
    client_ip = request.client.host if request.client else "unknown"
    rate_key = f"{client_ip}:{email_lower}"

    blocked, retry_after = login_rate_limiter.is_blocked(rate_key)
    if blocked:
        log_audit(
            db,
            action="login_rate_limited",
            resource_type="auth",
            actor_email=email_lower,
            status="denied",
            request=request,
            details={"retry_after_seconds": retry_after},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Try again in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )

    user = (
        db.query(User)
        .options(joinedload(User.role).joinedload(Role.permissions))
        .filter(User.email == email_lower, User.deleted_at.is_(None))
        .first()
    )

    if not user or not verify_password(payload.password, user.password_hash):
        login_rate_limiter.record_failure(rate_key)
        if user:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        log_audit(
            db,
            action="login_failed",
            resource_type="auth",
            resource_id=str(user.id) if user else None,
            actor_email=email_lower,
            actor_role=user.role.name if user and user.role else None,
            status="failure",
            request=request,
            details={"reason": "invalid_credentials"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        log_audit(
            db,
            action="login_blocked_inactive",
            resource_type="auth",
            resource_id=str(user.id),
            user=user,
            status="denied",
            request=request,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated by an administrator.",
        )

    login_rate_limiter.clear(rate_key)
    user.failed_login_attempts = 0
    user.last_login_at = datetime.now(timezone.utc)

    role_name = user.role.name if user.role else "user"
    token, expires_at = create_access_token(
        user_id=user.id,
        role_name=role_name,
        remember_me=payload.remember_me,
    )

    max_age = int((expires_at - datetime.now(timezone.utc)).total_seconds())
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=max_age,
        path="/",
    )

    log_audit(
        db,
        action="login_success",
        resource_type="auth",
        resource_id=str(user.id),
        user=user,
        status="success",
        request=request,
        details={"remember_me": payload.remember_me},
    )
    db.commit()

    return LoginResponse(
        user=_to_user_summary(db, user),
        redirect_to=ROLE_REDIRECTS.get(role_name, "/user/dashboard"),
        message="Login successful",
    )


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    try:
        user = get_current_user(request, db)
        log_audit(
            db,
            action="logout",
            resource_type="auth",
            resource_id=str(user.id),
            user=user,
            status="success",
            request=request,
        )
        db.commit()
    except HTTPException:
        pass

    response.delete_cookie(
        key=settings.COOKIE_NAME,
        path="/",
        httponly=True,
        samesite=settings.COOKIE_SAMESITE,
    )
    return {"message": "Logged out successfully"}


@router.get("/me", response_model=UserSummary)
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _to_user_summary(db, current_user)


@router.put("/profile", response_model=UserSummary)
def update_profile(
    payload: ProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.full_name = payload.full_name.strip()
    current_user.phone = payload.phone.strip() if payload.phone else None
    if current_user.role and current_user.role.name != "user":
        current_user.department = payload.department.strip() if payload.department else current_user.department

    log_audit(
        db,
        action="profile_updated",
        resource_type="user",
        resource_id=str(current_user.id),
        user=current_user,
        request=request,
    )
    db.commit()
    db.refresh(current_user)
    return _to_user_summary(db, current_user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must differ from current password.")

    current_user.password_hash = hash_password(payload.new_password)
    log_audit(
        db,
        action="password_changed",
        resource_type="user",
        resource_id=str(current_user.id),
        user=current_user,
        request=request,
    )
    db.commit()
    return {"message": "Password updated successfully."}


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    email_lower = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email_lower, User.deleted_at.is_(None)).first()

    demo_token = None
    if user and user.is_active:
        raw_token, token_hash = generate_reset_token()
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        log_audit(
            db,
            action="password_reset_requested",
            resource_type="auth",
            resource_id=str(user.id),
            actor_email=email_lower,
            request=request,
        )
        db.commit()
        if settings.APP_ENV == "development":
            demo_token = raw_token

    response_body = {
        "message": "If an active account matches that email, a password reset token has been generated.",
    }
    if demo_token is not None:
        response_body["demo_reset_token"] = demo_token
        response_body["demo_note"] = "Development mode only: no external SMTP server configured; use this token to complete reset."
    return response_body


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    token_hash = hash_reset_token(payload.token.strip())
    record = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used_at.is_(None),
        )
        .first()
    )
    if not record:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or already used reset token.")

    exp = record.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token has expired.")

    user = db.query(User).filter(User.id == record.user_id, User.deleted_at.is_(None)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")

    user.password_hash = hash_password(payload.new_password)
    record.used_at = datetime.now(timezone.utc)
    log_audit(
        db,
        action="password_reset_completed",
        resource_type="auth",
        resource_id=str(user.id),
        user=user,
        request=request,
    )
    db.commit()
    return {"message": "Password has been reset successfully. You may now sign in."}
