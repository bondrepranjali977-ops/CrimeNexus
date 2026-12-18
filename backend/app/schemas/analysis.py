from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class EntityOut(BaseModel):
    id: int
    investigation_id: int
    entity_code: str
    canonical_name: str
    normalized_name: str
    entity_type: str
    attributes: Optional[Dict[str, Any]] = None
    extraction_method: str
    confidence_score: float
    verification_status: str
    merged_into_id: Optional[int] = None
    mention_count: int = 0
    created_at: datetime


class EntityUpdateRequest(BaseModel):
    canonical_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    entity_type: Optional[str] = Field(
        default=None,
        pattern="^(PERSON|PHONE_NUMBER|LOCATION|ORGANIZATION|BANK_ACCOUNT|SOCIAL_MEDIA_ACCOUNT|EMAIL|CASE_ID)$",
    )
    verification_status: Optional[str] = Field(
        default=None, pattern="^(pending|verified|rejected)$"
    )
    attributes: Optional[Dict[str, Any]] = None


class EntityMatchOut(BaseModel):
    id: int
    investigation_id: int
    entity_a_id: int
    entity_a_name: str
    entity_b_id: int
    entity_b_name: str
    entity_type: str
    similarity_score: float
    match_reason: str
    status: str
    created_at: datetime


class EntityMatchResolveRequest(BaseModel):
    action: str = Field(pattern="^(merge|dismiss)$")
    keep_entity_id: Optional[int] = None


class RelationshipOut(BaseModel):
    id: int
    investigation_id: int
    source_entity_id: int
    source_entity_name: str
    source_entity_type: str
    target_entity_id: int
    target_entity_name: str
    target_entity_type: str
    relationship_type: str
    source_record_id: Optional[int] = None
    evidence_reference: str
    weight: float
    attributes: Optional[Dict[str, Any]] = None
    extraction_method: str
    confidence_score: float
    verification_status: str
    created_at: datetime


class RelationshipVerifyRequest(BaseModel):
    verification_status: str = Field(pattern="^(pending|verified|rejected)$")


class PatternReviewRequest(BaseModel):
    verification_status: str = Field(pattern="^(pending_review|confirmed_for_followup|dismissed)$")
    analyst_notes: Optional[str] = Field(default=None, max_length=2000)


class AnalysisResultSubmitRequest(BaseModel):
    investigation_id: int
    title: str = Field(min_length=4, max_length=200)
    executive_summary: str = Field(min_length=10, max_length=5000)
    analyst_observations: str = Field(min_length=5, max_length=5000)
    submit_to_investigator: bool = True
