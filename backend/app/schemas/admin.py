from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, EmailStr, Field


class AdminUserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role_name: str = Field(pattern="^(user|investigator|analyst|admin)$")
    phone: Optional[str] = Field(default=None, max_length=32)
    badge_number: Optional[str] = Field(default=None, max_length=48)
    department: Optional[str] = Field(default=None, max_length=120)
    is_active: bool = True


class AdminUserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    role_name: Optional[str] = Field(default=None, pattern="^(user|investigator|analyst|admin)$")
    phone: Optional[str] = Field(default=None, max_length=32)
    badge_number: Optional[str] = Field(default=None, max_length=48)
    department: Optional[str] = Field(default=None, max_length=120)
    is_active: Optional[bool] = None


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class UserPermissionOverrideRequest(BaseModel):
    permission_code: str
    is_granted: bool


class SystemSettingUpdate(BaseModel):
    value: str = Field(min_length=1, max_length=1000)


class DataSourceConfigUpdate(BaseModel):
    is_enabled: Optional[bool] = None
    max_file_size_mb: Optional[int] = Field(default=None, ge=1, le=100)
    accepted_formats: Optional[str] = Field(default=None, max_length=80)
    description: Optional[str] = Field(default=None, max_length=500)


class BackupCreateRequest(BaseModel):
    backup_name: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=500)


class RolePermissionsUpdate(BaseModel):
    permission_codes: List[str]


class SecurityUnlockRequest(BaseModel):
    target: str = Field(min_length=2, max_length=255)
