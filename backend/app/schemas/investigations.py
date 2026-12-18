from __future__ import annotations

from datetime import date, datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class InvestigationCreate(BaseModel):
    title: str = Field(min_length=4, max_length=200)
    description: str = Field(min_length=10, max_length=5000)
    crime_category: str = Field(min_length=2, max_length=80)
    incident_location: Optional[str] = Field(default=None, max_length=200)
    incident_date: Optional[date] = None
    priority: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    is_confidential: bool = True
    assigned_analyst_id: Optional[int] = None


class InvestigationUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=4, max_length=200)
    description: Optional[str] = Field(default=None, min_length=10, max_length=5000)
    crime_category: Optional[str] = Field(default=None, max_length=80)
    incident_location: Optional[str] = Field(default=None, max_length=200)
    incident_date: Optional[date] = None
    priority: Optional[str] = Field(default=None, pattern="^(low|medium|high|critical)$")
    status: Optional[str] = Field(
        default=None,
        pattern="^(open|active|under_analysis|pending_review|completed|closed)$",
    )
    assigned_analyst_id: Optional[int] = None


class InvestigationAssignmentOut(BaseModel):
    id: int
    user_id: int
    user_name: str
    user_email: str
    assignment_role: str
    access_level: str
    assigned_at: datetime


class InvestigationOut(BaseModel):
    id: int
    case_number: str
    title: str
    description: str
    crime_category: str
    incident_location: Optional[str] = None
    incident_date: Optional[date] = None
    priority: str
    status: str
    is_confidential: bool
    lead_investigator_id: Optional[int] = None
    lead_investigator_name: Optional[str] = None
    dataset_count: int = 0
    entity_count: int = 0
    relationship_count: int = 0
    pattern_count: int = 0
    assignments: List[InvestigationAssignmentOut] = []
    created_at: datetime
    updated_at: datetime


class DatasetOut(BaseModel):
    id: int
    investigation_id: int
    case_number: Optional[str] = None
    dataset_type: str
    original_filename: str
    file_format: str
    file_size: int
    row_count: int
    processing_status: str
    validation_summary: Optional[Dict[str, Any]] = None
    preprocessing_summary: Optional[Dict[str, Any]] = None
    error_message: Optional[str] = None
    uploaded_at: datetime
    processed_at: Optional[datetime] = None


class InvestigationNoteCreate(BaseModel):
    note_type: str = Field(default="observation", pattern="^(verification|observation|timeline_event|general)$")
    title: str = Field(min_length=2, max_length=180)
    content: str = Field(min_length=2, max_length=4000)
    event_timestamp: Optional[datetime] = None
    is_confidential: bool = True


class InvestigationNoteOut(BaseModel):
    id: int
    investigation_id: int
    author_id: Optional[int] = None
    author_name: Optional[str] = None
    note_type: str
    title: str
    content: str
    event_timestamp: Optional[datetime] = None
    is_confidential: bool
    created_at: datetime


class AnalysisJobRequest(BaseModel):
    investigation_id: int
    job_type: str = Field(default="full_pipeline", pattern="^(full_pipeline|preprocessing|entity_extraction|graph_analysis|pattern_detection)$")
    assigned_analyst_id: Optional[int] = None


class AnalysisJobOut(BaseModel):
    id: int
    investigation_id: int
    case_number: Optional[str] = None
    investigation_title: Optional[str] = None
    requested_by: Optional[int] = None
    assigned_analyst_id: Optional[int] = None
    job_type: str
    status: str
    progress_pct: int
    current_stage: str
    stages_log: Optional[List[Dict[str, Any]]] = None
    error_message: Optional[str] = None
    retry_count: int
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    created_at: datetime


class GeneratePdfReportRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    investigator_observations: Optional[str] = Field(default=None, max_length=5000)


class InvestigationReportOut(BaseModel):
    id: int
    investigation_id: int
    case_number: Optional[str] = None
    report_number: str
    title: str
    investigator_observations: Optional[str] = None
    analyst_observations: Optional[str] = None
    file_size: int
    summary_snapshot: Optional[Dict[str, Any]] = None
    generated_by_name: Optional[str] = None
    generated_at: datetime
