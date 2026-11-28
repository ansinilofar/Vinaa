from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.schemas import (
    HealthResponse,
    QuestionAnalysisResponse,
    QuestionInput,
    StudyPlanRequest,
    StudyPlanResponse,
)
from app.services.analysis import exact_repetitions
from app.services.planner import create_plan

app = FastAPI(title=settings.app_name, version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok", service=settings.app_name)


@app.post("/api/analysis/exact-repetitions", response_model=QuestionAnalysisResponse)
def analyze_repetitions(questions: list[QuestionInput]) -> QuestionAnalysisResponse:
    return exact_repetitions(questions)


@app.post("/api/plans/draft", response_model=StudyPlanResponse)
def draft_plan(request: StudyPlanRequest) -> StudyPlanResponse:
    return create_plan(request)
