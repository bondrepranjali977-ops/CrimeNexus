from __future__ import annotations

import hashlib
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Any, Deque, Dict, List, Optional, Tuple

import bcrypt
import jwt

from app.core.config import get_settings


def hash_password(plain_password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(plain_password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_access_token(
    user_id: int,
    role_name: str,
    remember_me: bool = False,
) -> Tuple[str, datetime]:
    settings = get_settings()
    expire_minutes = (
        settings.REMEMBER_ME_EXPIRE_MINUTES if remember_me else settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=expire_minutes)
    payload: Dict[str, Any] = {
        "sub": str(user_id),
        "role": role_name,
        "remember_me": remember_me,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": secrets.token_hex(12),
    }
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, expires_at


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
            options={"require": ["sub", "exp", "iat"]},
        )
        return payload
    except jwt.PyJWTError:
        return None


def generate_reset_token() -> Tuple[str, str]:
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    return raw_token, token_hash


def hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


class LoginRateLimiter:
    """Thread-safe sliding window rate limiter for login attempts."""

    def __init__(self) -> None:
        self._attempts: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def _prune(self, dq: Deque[float], window_seconds: int, now: float) -> None:
        cutoff = now - window_seconds
        while dq and dq[0] < cutoff:
            dq.popleft()

    def is_blocked(self, key: str) -> Tuple[bool, int]:
        settings = get_settings()
        now = time.monotonic()
        with self._lock:
            dq = self._attempts[key]
            self._prune(dq, settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS, now)
            if len(dq) >= settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS:
                retry_after = max(1, int(settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS - (now - dq[0])))
                return True, retry_after
            return False, 0

    def record_failure(self, key: str) -> None:
        settings = get_settings()
        now = time.monotonic()
        with self._lock:
            dq = self._attempts[key]
            self._prune(dq, settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS, now)
            dq.append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def list_locks(self) -> List[Dict[str, Any]]:
        settings = get_settings()
        now = time.monotonic()
        active: List[Dict[str, Any]] = []
        with self._lock:
            for key, dq in list(self._attempts.items()):
                self._prune(dq, settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS, now)
                if not dq:
                    self._attempts.pop(key, None)
                    continue
                is_locked = len(dq) >= settings.LOGIN_RATE_LIMIT_MAX_ATTEMPTS
                retry_after = (
                    max(1, int(settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS - (now - dq[0])))
                    if is_locked
                    else 0
                )
                active.append(
                    {
                        "key": key,
                        "attempts": len(dq),
                        "is_locked": is_locked,
                        "retry_after_seconds": retry_after,
                    }
                )
        return active

    def unlock_by_email_or_key(self, target: str) -> int:
        norm = target.strip().lower()
        removed = 0
        with self._lock:
            for key in list(self._attempts.keys()):
                if key.lower() == norm or key.lower().endswith(f":{norm}"):
                    self._attempts.pop(key, None)
                    removed += 1
        return removed


login_rate_limiter = LoginRateLimiter()
