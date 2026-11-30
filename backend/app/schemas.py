from datetime import date
from enum import StrEnum
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class HealthResponse(BaseModel):
    status: str
    service: str


class QuestionStatus(StrEnum):
    NOT_STARTED = "not_started"
    COMPLETED = "completed"
    NEED_REVISION = "need_revision"
    DIFFICULT = "difficult"


class QuestionInput(BaseModel):
    text: str = Field(min_length=3, max_length=5000)
    question_id: str | None = None
    source_paper_id: str | None = None
    unit_number: int | None = Field(default=None, ge=1)
    topic: str | None = None
    part: str | None = None
    marks: int | None = Field(default=None, ge=0, le=100)
    exam_year: int | None = Field(default=None, ge=1900, le=2200)
    priority: Literal["high", "medium", "low"] | None = None
    progress_status: Literal["not_started", "completed", "need_revision", "difficult"] | None = None


class QuestionOccurrence(BaseModel):
    normalized_text: str
    frequency: int
    years: list[int]


class QuestionAnalysisResponse(BaseModel):
    question_count: int
    exact_repetitions: list[QuestionOccurrence]
    note: str


class QuestionReviewRequest(BaseModel):
    question_text: str = Field(min_length=3, max_length=5000)
    question_number: str | None = Field(default=None, max_length=30)
    part: Literal["A", "B", "C"] | None = None
    marks: float | None = Field(default=None, ge=0, le=100)
    syllabus_unit_id: UUID | None = None
    topic_id: UUID | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)
    priority: Literal["high", "medium", "low"] | None = None
    verification_status: Literal["needs_review", "verified", "rejected"] = "needs_review"


class ManualQuestionCreateRequest(BaseModel):
    question_text: str = Field(min_length=3, max_length=5000)
    question_number: str | None = Field(default=None, max_length=30)
    part: Literal["A", "B", "C"] | None = None
    marks: float | None = Field(default=None, ge=0, le=100)


class PaperPermissionRequest(BaseModel):
    permission_confirmed: bool


class SubjectCreateRequest(BaseModel):
    university_name: str = Field(min_length=2, max_length=200)
    degree_name: str = Field(min_length=2, max_length=100)
    degree_level: Literal["UG", "PG"] = "UG"
    department_name: str = Field(min_length=2, max_length=200)
    department_code: str | None = Field(default=None, max_length=24)
    regulation_name: str = Field(min_length=2, max_length=100)
    semester_number: int = Field(ge=1, le=12)
    subject_code: str = Field(min_length=2, max_length=32)
    subject_name: str = Field(min_length=2, max_length=240)


class SyllabusUnitInput(BaseModel):
    unit_number: int = Field(ge=1, le=20)
    title: str = Field(min_length=2, max_length=240)
    topics: list[str] = Field(default_factory=list, max_length=100)


class SyllabusCreateRequest(BaseModel):
    subject_id: UUID
    version_label: str = Field(min_length=2, max_length=80)
    source_url: str | None = Field(default=None, max_length=1000)
    units: list[SyllabusUnitInput] = Field(min_length=1, max_length=20)

    @field_validator("source_url")
    @classmethod
    def validate_source_url(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        parsed = urlsplit(value.strip())
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Syllabus source must be a valid HTTP or HTTPS URL.")
        return value.strip()


class AIQuestionSuggestion(BaseModel):
    syllabus_unit_id: UUID | None
    topic_id: UUID | None
    confidence: float = Field(ge=0, le=1)
    rationale: str = Field(min_length=1, max_length=1000)


class SimilarQuestionGroupSuggestion(BaseModel):
    label: str = Field(min_length=3, max_length=160)
    question_ids: list[UUID] = Field(min_length=2, max_length=12)
    confidence: float = Field(ge=0, le=1)
    rationale: str = Field(min_length=1, max_length=1000)


class SimilarQuestionGroupsResponse(BaseModel):
    groups: list[SimilarQuestionGroupSuggestion] = Field(default_factory=list, max_length=20)


class SimilarGroupReviewRequest(BaseModel):
    verification_status: Literal["verified", "rejected"]


class StudyPlanRequest(BaseModel):
    exam_date: date
    available_hours_per_day: float = Field(gt=0, le=16)
    mode: Literal["regular", "quick_revision", "last_minute"] = "regular"
    questions: list[QuestionInput] = Field(min_length=1, max_length=1000)
    completed_question_texts: list[str] = Field(default_factory=list)
    completed_question_ids: list[str] = Field(default_factory=list)


class StudyTask(BaseModel):
    day: date
    question_indexes: list[int]
    suggested_hours: float


class StudyPlanResponse(BaseModel):
    tasks: list[StudyTask]
    note: str
