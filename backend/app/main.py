import json
import logging
from datetime import datetime, timezone
from typing import Annotated
from urllib.parse import quote
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.schemas import (
    HealthResponse,
    ManualQuestionCreateRequest,
    PaperPermissionRequest,
    QuestionAnalysisResponse,
    QuestionInput,
    QuestionReviewRequest,
    SimilarGroupReviewRequest,
    SubjectCreateRequest,
    SyllabusCreateRequest,
    StudyPlanRequest,
    StudyPlanResponse,
)
from app.services.analysis import exact_repetitions, normalize_question
from app.services.ai_router import AIUnavailable
from app.services.papers import upload_paper
from app.services.planner import create_plan
from app.services.priority import recompute_subject_priorities
from app.services.question_analyst import suggest_question_mapping
from app.services.repetition import rebuild_exact_groups
from app.services.similarity import suggest_subject_similar_groups
from app.services.supabase_rest import SupabaseRequestError, request, verify_admin

app = FastAPI(title=settings.app_name, version="0.1.0")
logger = logging.getLogger(__name__)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
)


def admin_user(authorization: Annotated[str | None, Header()] = None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in with an administrator account.")
    try:
        return verify_admin(authorization[7:].strip())
    except PermissionError as error:
        raise HTTPException(status_code=403, detail=str(error)) from error
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok", service=settings.app_name)


@app.post("/api/analysis/exact-repetitions", response_model=QuestionAnalysisResponse)
def analyze_repetitions(questions: list[QuestionInput]) -> QuestionAnalysisResponse:
    return exact_repetitions(questions)


@app.post("/api/plans/draft", response_model=StudyPlanResponse)
def draft_plan(request: StudyPlanRequest) -> StudyPlanResponse:
    return create_plan(request)


@app.post("/api/admin/papers", status_code=202)
async def create_paper(
    subject_id: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    permission_confirmed: Annotated[bool, Form()],
    exam_year: Annotated[int | None, Form(ge=1900, le=2200)] = None,
    exam_session: Annotated[str | None, Form(max_length=80)] = None,
    paper_format: Annotated[str | None, Form(max_length=100)] = None,
    source_name: Annotated[str | None, Form(max_length=300)] = None,
    source_url: Annotated[str | None, Form(max_length=1000)] = None,
    admin_id: str = Depends(admin_user),
):
    if not permission_confirmed:
        raise HTTPException(status_code=400, detail="Confirm permission to upload and process this paper.")
    if file.content_type != "application/pdf":
        raise HTTPException(status_code=415, detail="Upload a PDF file.")
    content = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(content) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"PDF exceeds the {settings.max_upload_mb} MB upload limit.")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="The file does not have a valid PDF signature.")
    if source_url:
        parsed_source = urlsplit(source_url)
        if parsed_source.scheme.lower() not in {"http", "https"} or not parsed_source.netloc:
            raise HTTPException(status_code=422, detail="Source URL must be a valid HTTP or HTTPS address.")
    try:
        result = upload_paper(
            subject_id=subject_id,
            exam_year=exam_year,
            exam_session=exam_session,
            paper_format=paper_format,
            source_name=source_name,
            source_url=source_url,
            permission_confirmed_by=admin_id,
            pdf_bytes=content,
        )
    except FileExistsError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    return result


@app.get("/api/admin/jobs/{job_id}")
def get_analysis_job(job_id: UUID, _admin: str = Depends(admin_user)):
    try:
        rows = request(f"rest/v1/analysis_jobs?id=eq.{job_id}&select=id,paper_id,status,error_code,created_at,completed_at")
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    if not rows:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    return rows[0]


@app.get("/api/admin/me")
def check_admin(_admin: str = Depends(admin_user)):
    return {"is_admin": True}


@app.get("/api/academic/subjects")
def list_academic_subjects(_admin: str = Depends(admin_user)):
    try:
        return request(
            "rest/v1/subjects?select=id,code,name,semesters(number),departments(name),regulations(name),syllabus_versions(id,version_label,source_url,approved_at,syllabus_units(id,unit_number,title,syllabus_topics(id,title)))&order=code"
        )
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


def upsert_record(table: str, conflict: str, values: dict, select: str = "id"):
    rows = request(
        f"rest/v1/{table}?on_conflict={conflict}&select={select}",
        method="POST",
        body=json.dumps([values]).encode(),
        prefer="resolution=merge-duplicates,return=representation",
    )
    return rows[0]


@app.post("/api/admin/subjects")
def create_subject(data: SubjectCreateRequest, _admin: str = Depends(admin_user)):
    try:
        university = upsert_record("universities", "name", {"name": data.university_name.strip()})
        degree = upsert_record("degrees", "university_id,name", {
            "university_id": university["id"], "name": data.degree_name.strip(), "level": data.degree_level,
        })
        department = upsert_record("departments", "university_id,name", {
            "university_id": university["id"], "name": data.department_name.strip(),
            "code": data.department_code.strip() if data.department_code else None,
        })
        regulation = upsert_record("regulations", "university_id,name", {
            "university_id": university["id"], "name": data.regulation_name.strip(),
        })
        semester = upsert_record("semesters", "number", {"number": data.semester_number})
        subject = upsert_record("subjects", "university_id,regulation_id,code", {
            "university_id": university["id"], "degree_id": degree["id"],
            "department_id": department["id"], "regulation_id": regulation["id"],
            "semester_id": semester["id"], "code": data.subject_code.strip().upper(),
            "name": data.subject_name.strip(),
        }, "id,code,name")
        return {"subject": subject, "message": "Academic subject saved. Add its official syllabus before paper review."}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/syllabi")
def create_syllabus(data: SyllabusCreateRequest, _admin: str = Depends(admin_user)):
    try:
        existing = request(
            f"rest/v1/syllabus_versions?subject_id=eq.{data.subject_id}&version_label=eq.{quote(data.version_label, safe='')}&select=id&limit=1"
        )
        if existing:
            raise HTTPException(status_code=409, detail="That syllabus version already exists for this subject.")
        version_id = request(
            "rest/v1/rpc/admin_create_syllabus",
            method="POST",
            body=json.dumps({
                "p_subject_id": str(data.subject_id),
                "p_version_label": data.version_label,
                "p_source_url": data.source_url,
                "p_units": [unit.model_dump() for unit in data.units],
            }).encode(),
        )
        return {"syllabus_version_id": version_id, "status": "pending_approval"}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/syllabi/{version_id}/approve")
def approve_syllabus(version_id: UUID, _admin: str = Depends(admin_user)):
    try:
        rows = request(f"rest/v1/syllabus_versions?id=eq.{version_id}&select=id,source_url")
        if not rows:
            raise HTTPException(status_code=404, detail="Syllabus version not found.")
        if not rows[0]["source_url"]:
            raise HTTPException(status_code=409, detail="Add the official source reference before approving this syllabus.")
        units = request(f"rest/v1/syllabus_units?syllabus_version_id=eq.{version_id}&select=id")
        if not units:
            raise HTTPException(status_code=409, detail="Add syllabus units before approving this syllabus.")
        request(
            f"rest/v1/syllabus_versions?id=eq.{version_id}",
            method="PATCH",
            body=json.dumps({"approved_at": datetime.now(timezone.utc).isoformat()}).encode(),
            prefer="return=minimal",
        )
        return {"syllabus_version_id": str(version_id), "status": "approved"}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/admin/papers")
def list_admin_papers(status: str = "pending_review", _admin: str = Depends(admin_user)):
    if status not in {"pending_review", "approved", "rejected"}:
        raise HTTPException(status_code=422, detail="Invalid paper status.")
    try:
        return request(
            f"rest/v1/question_papers?status=eq.{status}&select=id,subject_id,exam_year,exam_session,paper_format,source_name,source_url,permission_confirmed,storage_path,created_at,analysis_jobs(id,status,error_code,completed_at)&order=created_at.desc"
        )
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/papers/{paper_id}/permission")
def confirm_paper_permission(paper_id: UUID, data: PaperPermissionRequest, admin_id: str = Depends(admin_user)):
    if not data.permission_confirmed:
        raise HTTPException(status_code=400, detail="Permission confirmation is required.")
    try:
        papers = request(f"rest/v1/question_papers?id=eq.{paper_id}&select=id,status")
        if not papers:
            raise HTTPException(status_code=404, detail="Question paper not found.")
        if papers[0]["status"] != "pending_review":
            raise HTTPException(status_code=409, detail="Permission can only be confirmed while a paper awaits review.")
        request(
            f"rest/v1/question_papers?id=eq.{paper_id}", method="PATCH",
            body=json.dumps({"permission_confirmed": True, "permission_confirmed_by": admin_id, "permission_confirmed_at": datetime.now(timezone.utc).isoformat()}).encode(),
            prefer="return=minimal",
        )
        request("rest/v1/audit_logs", method="POST", body=json.dumps([{"actor_id": admin_id, "action": "confirmed_paper_processing_permission", "table_name": "question_papers", "record_id": str(paper_id)}]).encode(), prefer="return=minimal")
        return {"paper_id": str(paper_id), "permission_confirmed": True}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/admin/papers/{paper_id}/questions")
def get_extracted_questions(paper_id: UUID, _admin: str = Depends(admin_user)):
    try:
        return request(
            f"rest/v1/extracted_questions?paper_id=eq.{paper_id}&select=id,question_number,part,marks,question_text,extraction_method,question_analysis(verification_status,syllabus_unit_id,topic_id,confidence,priority,priority_reason)&order=question_number"
        )
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/papers/{paper_id}/questions", status_code=201)
def add_manual_question(paper_id: UUID, data: ManualQuestionCreateRequest, _admin: str = Depends(admin_user)):
    try:
        papers = request(f"rest/v1/question_papers?id=eq.{paper_id}&select=id,status,subject_id,permission_confirmed")
        if not papers:
            raise HTTPException(status_code=404, detail="Question paper not found.")
        if papers[0]["status"] != "pending_review":
            raise HTTPException(status_code=409, detail="Questions can only be added to papers awaiting review.")
        rows = request(
            "rest/v1/extracted_questions?select=id",
            method="POST",
            body=json.dumps([{
                "paper_id": str(paper_id),
                "question_number": data.question_number,
                "part": data.part,
                "marks": data.marks,
                "question_text": data.question_text,
                "normalized_text": normalize_question(data.question_text),
                "extraction_method": "manual",
            }]).encode(),
            prefer="return=representation",
        )
        return rows[0]
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.patch("/api/admin/questions/{question_id}")
def review_question(question_id: UUID, update: QuestionReviewRequest, admin_id: str = Depends(admin_user)):
    if update.verification_status == "verified" and (update.syllabus_unit_id is None or update.confidence is None):
        raise HTTPException(status_code=422, detail="Verified questions require a syllabus unit and confidence score.")
    try:
        question = request(
            f"rest/v1/extracted_questions?id=eq.{question_id}&select=id,paper_id",
        )
        if not question:
            raise HTTPException(status_code=404, detail="Extracted question not found.")
        paper = request(f"rest/v1/question_papers?id=eq.{question[0]['paper_id']}&select=status,syllabus_version_id")
        if not paper or paper[0]["status"] != "pending_review":
            raise HTTPException(status_code=409, detail="Only questions in a paper awaiting review can be edited.")
        if update.verification_status == "verified":
            syllabus_id = paper[0].get("syllabus_version_id")
            if not syllabus_id:
                raise HTTPException(status_code=409, detail="Link an approved official syllabus to this paper before verifying questions.")
            approved = request(f"rest/v1/syllabus_versions?id=eq.{syllabus_id}&approved_at=not.is.null&select=id&limit=1")
            if not approved:
                raise HTTPException(status_code=409, detail="The paper's syllabus must be approved before verifying questions.")
            valid_units = request(
                f"rest/v1/syllabus_units?id=eq.{update.syllabus_unit_id}&syllabus_version_id=eq.{syllabus_id}&select=id&limit=1"
            )
            if not valid_units:
                raise HTTPException(status_code=422, detail="Choose a unit from this paper's approved syllabus.")
            if update.topic_id:
                valid_topics = request(
                    f"rest/v1/syllabus_topics?id=eq.{update.topic_id}&unit_id=eq.{update.syllabus_unit_id}&select=id&limit=1"
                )
                if not valid_topics:
                    raise HTTPException(status_code=422, detail="Choose a topic from the selected syllabus unit.")
        prior = request(f"rest/v1/question_analysis?question_id=eq.{question_id}&select=priority_reason&limit=1")
        priority_reason = dict(prior[0].get("priority_reason") or {}) if prior else {}
        if update.priority:
            priority_reason["priority_source"] = "administrator"
            priority_reason["explanation"] = ["Priority was assigned by an administrator after review."]
            priority_reason.pop("priority_score", None)
        else:
            priority_reason.pop("priority_source", None)
            priority_reason.pop("priority_score", None)
            priority_reason.pop("explanation", None)
        question_fields = {
            "question_text": update.question_text,
            "normalized_text": normalize_question(update.question_text),
            "question_number": update.question_number,
            "part": update.part,
            "marks": update.marks,
        }
        request(
            f"rest/v1/extracted_questions?id=eq.{question_id}",
            method="PATCH",
            body=json.dumps(question_fields).encode(),
            prefer="return=minimal",
        )
        analysis = {
            "question_id": str(question_id),
            "syllabus_unit_id": str(update.syllabus_unit_id) if update.syllabus_unit_id else None,
            "topic_id": str(update.topic_id) if update.topic_id else None,
            "confidence": update.confidence,
            "priority": update.priority,
            "priority_reason": priority_reason,
            "verification_status": update.verification_status,
            "verified_by": admin_id if update.verification_status == "verified" else None,
            "verified_at": datetime.now(timezone.utc).isoformat() if update.verification_status == "verified" else None,
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        }
        request(
            "rest/v1/question_analysis?on_conflict=question_id",
            method="POST",
            body=json.dumps([analysis]).encode(),
            prefer="resolution=merge-duplicates,return=minimal",
        )
        return {"question_id": str(question_id), "verification_status": update.verification_status}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/questions/{question_id}/analyze")
def analyze_question_for_review(question_id: UUID, force: bool = False, _admin: str = Depends(admin_user)):
    try:
        questions = request(f"rest/v1/extracted_questions?id=eq.{question_id}&select=id,paper_id,question_text")
        if not questions:
            raise HTTPException(status_code=404, detail="Question not found.")
        question = questions[0]
        papers = request(f"rest/v1/question_papers?id=eq.{question['paper_id']}&select=id,syllabus_version_id,status")
        if not papers or papers[0]["status"] != "pending_review":
            raise HTTPException(status_code=409, detail="Only questions in a paper awaiting review can be analyzed.")
        existing = request(
            f"rest/v1/question_analysis?question_id=eq.{question_id}&select=syllabus_unit_id,topic_id,confidence,verification_status,priority_reason,analyzed_at&limit=1"
        )
        if existing and existing[0].get("analyzed_at") and not force:
            return {"cached": True, **existing[0]}
        syllabus_id = papers[0].get("syllabus_version_id")
        if not syllabus_id:
            raise HTTPException(status_code=409, detail="Select and approve an official syllabus before asking AI for a mapping suggestion.")
        versions = request(f"rest/v1/syllabus_versions?id=eq.{syllabus_id}&select=id,approved_at,syllabus_units(id,unit_number,title,syllabus_topics(id,title))")
        if not versions or not versions[0].get("approved_at"):
            raise HTTPException(status_code=409, detail="The linked syllabus is not approved.")
        units = versions[0].get("syllabus_units") or []
        if not units:
            raise HTTPException(status_code=409, detail="The approved syllabus contains no units.")
        suggestion = suggest_question_mapping(question["question_text"], units)
        analysis = {
            "question_id": str(question_id),
            "syllabus_unit_id": str(suggestion.syllabus_unit_id) if suggestion.syllabus_unit_id else None,
            "topic_id": str(suggestion.topic_id) if suggestion.topic_id else None,
            "confidence": suggestion.confidence,
            "verification_status": "needs_review",
            "priority": None,
            "priority_reason": {"ai_suggestion_rationale": suggestion.rationale},
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        }
        request("rest/v1/question_analysis?on_conflict=question_id", method="POST", body=json.dumps([analysis]).encode(), prefer="resolution=merge-duplicates,return=minimal")
        return {"cached": False, **analysis}
    except AIUnavailable as error:
        raise HTTPException(status_code=503, detail=f"AI analysis is temporarily unavailable. {error}") from error
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/subjects/{subject_id}/similarity-analysis")
def analyze_subject_similarities(subject_id: UUID, _admin: str = Depends(admin_user)):
    try:
        subjects = request(f"rest/v1/subjects?id=eq.{subject_id}&select=id&limit=1")
        if not subjects:
            raise HTTPException(status_code=404, detail="Subject not found.")
        return suggest_subject_similar_groups(str(subject_id))
    except AIUnavailable as error:
        raise HTTPException(status_code=503, detail=f"Similarity analysis is temporarily unavailable. {error}") from error
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/admin/subjects/{subject_id}/similar-groups")
def get_subject_similar_groups(subject_id: UUID, _admin: str = Depends(admin_user)):
    try:
        return request(
            f"rest/v1/question_groups?subject_id=eq.{subject_id}&group_type=eq.similar&verification_status=eq.needs_review"
            "&select=id,label,reason,confidence,created_at,question_group_members(question_id,extracted_questions(question_number,question_text,question_analysis(verification_status),question_papers(exam_year)))"
            "&order=created_at.desc"
        )
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.patch("/api/admin/similar-groups/{group_id}")
def review_similar_group(group_id: UUID, update: SimilarGroupReviewRequest, admin_id: str = Depends(admin_user)):
    try:
        groups = request(f"rest/v1/question_groups?id=eq.{group_id}&group_type=eq.similar&select=id,subject_id,verification_status&limit=1")
        if not groups:
            raise HTTPException(status_code=404, detail="Similar question group not found.")
        group = groups[0]
        if group["verification_status"] != "needs_review":
            raise HTTPException(status_code=409, detail="This suggestion has already been reviewed.")
        if update.verification_status == "verified":
            members = request(
                f"rest/v1/question_group_members?group_id=eq.{group_id}&select=question_id,extracted_questions!inner(question_analysis!inner(verification_status),question_papers!inner(subject_id,status))"
                f"&extracted_questions.question_analysis.verification_status=eq.verified&extracted_questions.question_papers.subject_id=eq.{group['subject_id']}&extracted_questions.question_papers.status=eq.approved"
            )
            if len(members) < 2:
                raise HTTPException(status_code=409, detail="At least two currently verified questions from this subject are required.")
        timestamp = datetime.now(timezone.utc).isoformat()
        request(
            f"rest/v1/question_groups?id=eq.{group_id}", method="PATCH",
            body=json.dumps({
                "verification_status": update.verification_status,
                "verified_by": admin_id,
                "verified_at": timestamp,
            }).encode(), prefer="return=minimal",
        )
        action = "verified_similar_question_group" if update.verification_status == "verified" else "rejected_similar_question_group"
        request("rest/v1/audit_logs", method="POST", body=json.dumps([{"actor_id": admin_id, "action": action, "table_name": "question_groups", "record_id": str(group_id)}]).encode(), prefer="return=minimal")
        return {"group_id": str(group_id), "verification_status": update.verification_status}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/admin/papers/{paper_id}/publish")
def publish_paper(paper_id: UUID, _admin: str = Depends(admin_user)):
    try:
        papers = request(f"rest/v1/question_papers?id=eq.{paper_id}&select=id,status,subject_id")
        if not papers:
            raise HTTPException(status_code=404, detail="Question paper not found.")
        if papers[0]["status"] != "pending_review":
            raise HTTPException(status_code=409, detail="Only a paper awaiting review can be published.")
        if not papers[0].get("permission_confirmed"):
            raise HTTPException(status_code=409, detail="Confirm permission to process this paper before publishing it.")
        questions = request(f"rest/v1/extracted_questions?paper_id=eq.{paper_id}&select=id")
        if not questions:
            raise HTTPException(status_code=409, detail="This paper has no extracted questions to publish.")
        ids = ",".join(question["id"] for question in questions)
        verified = request(f"rest/v1/question_analysis?question_id=in.({ids})&verification_status=eq.verified&select=question_id")
        if len(verified) != len(questions):
            raise HTTPException(status_code=409, detail="Review and verify every extracted question before publishing.")
        request(
            f"rest/v1/question_papers?id=eq.{paper_id}",
            method="PATCH",
            body=json.dumps({"status": "approved"}).encode(),
            prefer="return=minimal",
        )
        try:
            repetition_groups = rebuild_exact_groups(papers[0].get("subject_id") or "")
        except SupabaseRequestError:
            logger.exception("Paper published, but exact repetition groups were not refreshed")
            repetition_groups = None
        try:
            priority_updates = recompute_subject_priorities(papers[0].get("subject_id") or "")
        except SupabaseRequestError:
            logger.exception("Paper published, but deterministic priorities were not refreshed")
            priority_updates = None
        return {"paper_id": str(paper_id), "status": "approved", "published_question_count": len(questions), "exact_repetition_groups_updated": repetition_groups, "priorities_calculated": priority_updates}
    except SupabaseRequestError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
