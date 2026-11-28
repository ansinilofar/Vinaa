from datetime import date
from enum import StrEnum

from pydantic import BaseModel, Field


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
    source_paper_id: str | None = None
    unit_number: int | None = Field(default=None, ge=1)
    topic: str | None = None
    part: str | None = None
    marks: int | None = Field(default=None, ge=0, le=100)
    exam_year: int | None = Field(default=None, ge=1900, le=2200)


class QuestionOccurrence(BaseModel):
    normalized_text: str
    frequency: int
    years: list[int]


class QuestionAnalysisResponse(BaseModel):
    question_count: int
    exact_repetitions: list[QuestionOccurrence]
    note: str


class StudyPlanRequest(BaseModel):
    exam_date: date
    available_hours_per_day: float = Field(gt=0, le=16)
    questions: list[QuestionInput] = Field(min_length=1, max_length=1000)
    completed_question_texts: list[str] = []


class StudyTask(BaseModel):
    day: date
    question_indexes: list[int]
    suggested_hours: float


class StudyPlanResponse(BaseModel):
    tasks: list[StudyTask]
    note: str
