from __future__ import annotations

from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class EvidenceFileOut(BaseModel):
    id: int
    original_filename: str
    mime_type: str
    file_size: int
    sha256_hash: str
    description: Optional[str] = None
    created_at: datetime


class CrimeReportCreate(BaseModel):
    title: str = Field(min_length=4, max_length=200)
    crime_category: str = Field(min_length=2, max_length=80)
    incident_date: date
    incident_time: Optional[str] = Field(default=None, max_length=20)
    location: str = Field(min_length=2, max_length=200)
    description: str = Field(min_length=10, max_length=5000)
    people_involved: Optional[str] = Field(default=None, max_length=2000)
    supporting_info: Optional[str] = Field(default=None, max_length=2000)
    contact_info: Optional[str] = Field(default=None, max_length=120)
    is_anonymous: bool = False


class CrimeReportOut(BaseModel):
    id: int
    report_number: str
    reporter_id: Optional[int] = None
    reporter_name: Optional[str] = None
    title: str
    crime_category: str
    incident_date: date
    incident_time: Optional[str] = None
    location: str
    description: str
    people_involved: Optional[str] = None
    supporting_info: Optional[str] = None
    contact_info: Optional[str] = None
    is_anonymous: bool = False
    status: str
    rejection_reason: Optional[str] = None
    verification_notes: Optional[str] = None
    linked_investigation_id: Optional[int] = None
    linked_case_number: Optional[str] = None
    evidence_files: List[EvidenceFileOut] = []
    created_at: datetime
    updated_at: datetime


class CrimeReportReviewRequest(BaseModel):
    action: str = Field(
        pattern="^(under_review|request_info|accept|reject|link_case|close)$"
    )
    verification_notes: Optional[str] = Field(default=None, max_length=2000)
    rejection_reason: Optional[str] = Field(default=None, max_length=2000)
    linked_investigation_id: Optional[int] = None
    create_new_investigation: bool = False
    new_case_priority: str = Field(default="medium", pattern="^(low|medium|high|critical)$")


class SupportTicketCreate(BaseModel):
    subject: str = Field(min_length=4, max_length=160)
    category: str = Field(default="general", max_length=64)
    message: str = Field(min_length=10, max_length=3000)


class SupportTicketOut(BaseModel):
    id: int
    ticket_number: str
    subject: str
    category: str
    message: str
    status: str
    admin_reply: Optional[str] = None
    created_at: datetime
    updated_at: datetime
