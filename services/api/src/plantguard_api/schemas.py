from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from enum import Enum
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ServiceStatus(str, Enum):
    OK = "ok"


class HealthResponse(BaseModel):
    status: ServiceStatus
    service: str


class ValidationStatus(str, Enum):
    VALIDATED = "validated"


class ObservationValidationResult(BaseModel):
    request_id: UUID
    status: ValidationStatus
    received_at: datetime
    persisted: bool = False
    analysis_started: bool = False
    message: str


class PhotoUploadResult(BaseModel):
    storage_key: str
    media_type: str
    size_bytes: int
    checksum_sha256: str
    width: int
    height: int
    read_url: str
    delete_url: str
    links_expire_at: datetime


class SpeciesStatus(str, Enum):
    UNCONFIRMED = "unconfirmed"
    SUGGESTED = "suggested"
    CONFIRMED = "confirmed"


class CareActionType(str, Enum):
    WATERED = "watered"
    FERTILIZED = "fertilized"
    REPOTTED = "repotted"
    MOVED = "moved"
    PRUNED = "pruned"
    TREATED = "treated"
    OTHER = "other"


class PlantCreate(BaseModel):
    nickname: str = Field(min_length=1, max_length=100)
    species_scientific_name: Optional[str] = Field(default=None, max_length=160)
    species_common_name: Optional[str] = Field(default=None, max_length=160)
    species_status: SpeciesStatus = SpeciesStatus.UNCONFIRMED


class EnvironmentLimits(BaseModel):
    model_config = ConfigDict(extra="forbid")

    humidity_min: float = Field(ge=0, le=100)
    humidity_max: float = Field(ge=0, le=100)
    temperature_min: float = Field(ge=-50, le=70)
    temperature_max: float = Field(ge=-50, le=70)

    @model_validator(mode="after")
    def check_order(self) -> EnvironmentLimits:
        if self.humidity_min >= self.humidity_max or self.temperature_min >= self.temperature_max:
            raise ValueError("Минимум должен быть меньше максимума")
        return self


class PlantResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    nickname: str
    species_scientific_name: Optional[str]
    species_common_name: Optional[str]
    species_status: SpeciesStatus
    created_at: datetime
    updated_at: datetime


class PhotoResult(BaseModel):
    id: UUID
    storage_key: str
    original_filename: str
    media_type: str
    size_bytes: int
    checksum_sha256: str
    read_url: str


class ObservationResult(BaseModel):
    id: UUID
    plant_id: UUID
    description: Optional[str]
    humidity_pct: Optional[float]
    temperature_c: Optional[float]
    observed_at: datetime
    created_at: datetime
    photos: list[PhotoResult]
    identification: Optional[IdentificationResult] = None


class EnvironmentReadingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    humidity_pct: Optional[Decimal] = Field(default=None, ge=0, le=100, decimal_places=2)
    temperature_c: Optional[Decimal] = Field(default=None, ge=-50, le=70, decimal_places=2)

    @model_validator(mode="after")
    def require_measurement(self) -> EnvironmentReadingCreate:
        if self.humidity_pct is None and self.temperature_c is None:
            raise ValueError("Укажите температуру или влажность")
        return self


class ReadingReplacement(EnvironmentReadingCreate):
    humidity_pct: Optional[Decimal] = Field(ge=0, le=100, decimal_places=2)
    temperature_c: Optional[Decimal] = Field(ge=-50, le=70, decimal_places=2)
    expected_revision: int = Field(ge=1, strict=True)
    reason: Optional[str] = Field(default=None, max_length=300)


class EnvironmentReadingResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    plant_id: UUID
    occurred_at: datetime
    temperature_c: Optional[float]
    humidity_pct: Optional[float]
    revision: int


class CorrectionResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    revision: int
    created_at: datetime
    temperature_c: Optional[float]
    humidity_pct: Optional[float]
    reason: Optional[str]


class ReadingHistoryResult(BaseModel):
    current: EnvironmentReadingResult
    corrections: list[CorrectionResult]


class PlantAlertResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    plant_id: UUID
    alert_code: str
    severity: str
    occurred_at: datetime
    acknowledged_at: Optional[datetime]
    reading: Optional[EnvironmentReadingResult] = None
    original_value: Optional[float] = None


class CareIntervals(BaseModel):
    model_config = ConfigDict(extra="forbid")

    watering_days: Optional[int] = Field(ge=1, le=365, strict=True)
    feeding_days: Optional[int] = Field(ge=1, le=365, strict=True)


class CareSchedule(CareIntervals):
    watering_due_at: Optional[datetime]
    feeding_due_at: Optional[datetime]


class CareEventCreate(BaseModel):
    action_type: CareActionType
    notes: Optional[str] = Field(default=None, max_length=2000)
    performed_at: Optional[datetime] = None


class CareEventResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    plant_id: UUID
    action_type: CareActionType
    notes: Optional[str]
    performed_at: datetime
    created_at: datetime


class DecisionEvidenceResult(BaseModel):
    code: str
    confidence: float = Field(ge=0, le=1)
    source: str


class AssessmentDetails(BaseModel):
    evidence: list[DecisionEvidenceResult]
    recommended_actions: list[str]
    explanation_source: str
    policy_version: str


class StoredAssessmentResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    observation_id: UUID
    status: str
    identified_scientific_name: Optional[str]
    identification_confidence: Optional[float]
    finding_code: Optional[str]
    finding_confidence: Optional[float]
    risk_level: str
    explanation: Optional[str]
    decision_details: Optional[AssessmentDetails] = None
    model_version: Optional[str]
    created_at: datetime


class PlantHistoryResult(BaseModel):
    plant: PlantResult
    observations: list[ObservationResult]
    care_events: list[CareEventResult]
    assessments: list[StoredAssessmentResult]


class SpeciesCandidateResult(BaseModel):
    species_code: str
    scientific_name: str
    common_name: str
    confidence: float = Field(ge=0, le=1)


class IdentificationResult(BaseModel):
    rejected: bool = False
    observation_id: UUID
    candidates: list[SpeciesCandidateResult] = Field(min_length=1, max_length=5)
    recognized: bool
    needs_review: bool
    model_version: str


class PlantSpeciesUpdate(BaseModel):
    scientific_name: str = Field(min_length=1, max_length=160)
    common_name: Optional[str] = Field(default=None, max_length=160)


class VisualFindingResult(BaseModel):
    code: str
    confidence: float = Field(ge=0, le=1)


class VisualAnalysisResult(BaseModel):
    observation_id: UUID
    analyzable: bool
    findings: list[VisualFindingResult]
    model_version: str


class TextFindingResult(BaseModel):
    code: str
    confidence: float = Field(ge=0, le=1)


class TextAnalysisResult(BaseModel):
    observation_id: UUID
    analyzable: bool
    findings: list[TextFindingResult]
    model_version: str


class PhotoComparisonResult(BaseModel):
    reference_observation_id: UUID
    current_observation_id: UUID
    comparable: bool
    reasons: list[str]
    metrics: dict[str, float]
    model_version: str


class FindingChangeResult(BaseModel):
    code: str
    previous_confidence: float = Field(ge=0, le=1)
    current_confidence: float = Field(ge=0, le=1)
    direction: str


class ObservationDynamicsResult(BaseModel):
    reference_observation_id: UUID
    current_observation_id: UUID
    comparable: bool
    comparison_reasons: list[str]
    trend: str
    changes: list[FindingChangeResult]
    care_events: list[CareEventResult]


class DecisionAssessmentResult(AssessmentDetails):
    assessment_id: UUID
    observation_id: UUID
    status: str
    risk_level: str
    requires_species_confirmation: bool
    requires_more_data: bool
    conflicting_evidence: bool
    missing_inputs: list[str]
    explanation: str
    model_version: str


class UserCreate(BaseModel):
    email: str = Field(
        min_length=5,
        max_length=320,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
    )
    display_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=10, max_length=128)


class UserLogin(BaseModel):
    email: str = Field(
        min_length=5,
        max_length=320,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
    )
    password: str = Field(min_length=1, max_length=128)


class UserResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    display_name: str
    created_at: datetime


class UserRegistrationResult(UserResult):
    access_token: str
    token_type: str = "bearer"
