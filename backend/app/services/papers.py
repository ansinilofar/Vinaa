import hashlib
import json
import re
import uuid
from datetime import datetime, timezone
from io import BytesIO
from urllib.parse import quote

import pymupdf as fitz

from app.config import settings
from app.schemas import QuestionInput
from app.services.analysis import normalize_question
from app.services.supabase_rest import SupabaseRequestError, request


def numbered_questions(text: str) -> list[tuple[str, str, int | None, str | None]]:
    """Split only on explicit numbered-question starts; leave uncertain text for review."""
    lines = [line.strip() for line in text.replace("\r", "").split("\n")]
    starts: list[tuple[int, str]] = []
    pattern = re.compile(r"^(?:Q(?:uestion)?\s*)?(\d{1,2})\s*[.) :]\s+(.+)$", re.IGNORECASE)
    for index, line in enumerate(lines):
        match = pattern.match(line)
        if match:
            starts.append((index, match.group(1)))
    questions = []
    for position, (start, number) in enumerate(starts):
        end = starts[position + 1][0] if position + 1 < len(starts) else len(lines)
        block = "\n".join(part for part in lines[start:end] if part).strip()
        if len(block) < 5:
            continue
        part_match = re.search(r"\bPart\s*([ABC])\b", block, re.IGNORECASE)
        marks_match = re.search(r"\b(\d{1,3})\s*marks?\b", block, re.IGNORECASE)
        questions.append((number, block, int(marks_match.group(1)) if marks_match else None, part_match.group(1).upper() if part_match else None))
    return questions


def extract_pdf_text(pdf_bytes: bytes) -> tuple[str, str]:
    """Extract selectable text and OCR image-only pages when local Tesseract is available."""
    with fitz.open(stream=BytesIO(pdf_bytes), filetype="pdf") as document:
        pages = []
        needs_ocr: list[int] = []
        for index, page in enumerate(document):
            page_text = page.get_text("text")
            pages.append(page_text)
            sparse_text = len(re.sub(r"\s", "", page_text)) < 40
            if sparse_text and page.get_images(full=True):
                needs_ocr.append(index)

        if len(re.sub(r"\s", "", "".join(pages))) < 40:
            needs_ocr = [index for index, text in enumerate(pages) if len(re.sub(r"\s", "", text)) < 40]

        if not needs_ocr:
            return "\n".join(pages), "text"
        if len(needs_ocr) > settings.ocr_max_pages:
            raise ValueError("OCR_PAGE_LIMIT")
        try:
            from PIL import Image
            import pytesseract
        except ImportError as error:
            raise ValueError("OCR_UNAVAILABLE") from error

        for index in needs_ocr:
            page = document[index]
            pixels = page.get_pixmap(dpi=220, alpha=False)
            try:
                with Image.open(BytesIO(pixels.tobytes("png"))) as image:
                    pages[index] = pytesseract.image_to_string(image, lang=settings.ocr_language, timeout=45)
            except pytesseract.TesseractNotFoundError as error:
                raise ValueError("OCR_UNAVAILABLE") from error
            except pytesseract.TesseractError as error:
                raise ValueError("OCR_FAILED") from error
            except RuntimeError as error:
                # pytesseract reports a timeout as RuntimeError.
                raise ValueError("OCR_TIMEOUT") from error
        return "\n".join(pages), "text_ocr"


def process_paper_job(job_id: str, paper_id: str, pdf_bytes: bytes) -> None:
    """Extract text and persist draft questions; every result remains pending admin review."""
    try:
        request(
            f"rest/v1/analysis_jobs?id=eq.{quote(job_id)}",
            method="PATCH",
            body=json.dumps({"status": "processing"}).encode(),
            prefer="return=minimal",
        )
        existing_questions = request(f"rest/v1/extracted_questions?paper_id=eq.{quote(paper_id)}&select=id&limit=1")
        if existing_questions:
            request(
                f"rest/v1/analysis_jobs?id=eq.{quote(job_id)}",
                method="PATCH",
                body=json.dumps({"status": "completed", "completed_at": datetime.now(timezone.utc).isoformat(), "locked_at": None}).encode(),
                prefer="return=minimal",
            )
            return
        text, extraction_method = extract_pdf_text(pdf_bytes)
        if len(re.sub(r"\s", "", text)) < 40:
            raise ValueError("OCR_NO_TEXT" if extraction_method == "text_ocr" else "OCR_REQUIRED")
        blocks = numbered_questions(text)
        if not blocks:
            raise ValueError("NO_NUMBERED_QUESTIONS")
        records = [
            {
                "paper_id": paper_id,
                "question_number": number,
                "part": part,
                "marks": marks,
                "question_text": question,
                "normalized_text": normalize_question(question),
                "extraction_method": extraction_method,
            }
            for number, question, marks, part in blocks
        ]
        request("rest/v1/extracted_questions", method="POST", body=json.dumps(records).encode(), prefer="return=minimal")
        request(
            f"rest/v1/analysis_jobs?id=eq.{quote(job_id)}",
            method="PATCH",
            body=json.dumps({"status": "completed", "completed_at": datetime.now(timezone.utc).isoformat(), "locked_at": None}).encode(),
            prefer="return=minimal",
        )
    except SupabaseRequestError:
        # Let the durable worker retry temporary database failures.
        raise
    except Exception as error:
        code = str(error) if str(error) in {"OCR_REQUIRED", "OCR_UNAVAILABLE", "OCR_PAGE_LIMIT", "OCR_FAILED", "OCR_TIMEOUT", "OCR_NO_TEXT", "NO_NUMBERED_QUESTIONS"} else "EXTRACTION_FAILED"
        request(
            f"rest/v1/analysis_jobs?id=eq.{quote(job_id)}",
            method="PATCH",
            body=json.dumps({"status": "failed", "error_code": code, "completed_at": datetime.now(timezone.utc).isoformat(), "locked_at": None}).encode(),
            prefer="return=minimal",
        )


def upload_paper(*, subject_id: str, exam_year: int | None, exam_session: str | None, paper_format: str | None, source_name: str | None, source_url: str | None, permission_confirmed_by: str, pdf_bytes: bytes) -> dict:
    digest = hashlib.sha256(pdf_bytes).hexdigest()
    existing = request(
        f"rest/v1/question_papers?subject_id=eq.{quote(subject_id)}&content_sha256=eq.{digest}&select=id&limit=1"
    )
    if existing:
        raise FileExistsError("This paper has already been uploaded for the selected subject.")

    paper_id = str(uuid.uuid4())
    job_id = str(uuid.uuid4())
    # Use a per-upload object path so rollback from a concurrent duplicate upload
    # cannot delete the object already referenced by the winning paper row.
    storage_path = f"{subject_id}/{paper_id}.pdf"
    syllabi = request(
        f"rest/v1/syllabus_versions?subject_id=eq.{quote(subject_id)}&approved_at=not.is.null&select=id&order=approved_at.desc&limit=1"
    )
    object_path = f"storage/v1/object/question-papers/{quote(storage_path, safe='/')}"
    request(object_path, method="POST", body=pdf_bytes, content_type="application/pdf", prefer="resolution=ignore-duplicates")
    try:
        papers = request(
            "rest/v1/question_papers",
            method="POST",
            body=json.dumps([{
                "id": paper_id,
                "subject_id": subject_id,
                "syllabus_version_id": syllabi[0]["id"] if syllabi else None,
                "exam_year": exam_year,
                "exam_session": exam_session,
                "paper_format": paper_format,
                "source_name": source_name,
                "source_url": source_url,
                "permission_confirmed": True,
                "permission_confirmed_by": permission_confirmed_by,
                "permission_confirmed_at": datetime.now(timezone.utc).isoformat(),
                "storage_path": storage_path,
                "content_sha256": digest,
                "status": "pending_review",
            }]).encode(),
            prefer="return=representation",
        )
        request(
            "rest/v1/analysis_jobs",
            method="POST",
            body=json.dumps([{"id": job_id, "paper_id": paper_id, "status": "pending"}]).encode(),
            prefer="return=minimal",
        )
    except Exception:
        for cleanup_path in (f"rest/v1/question_papers?id=eq.{quote(paper_id)}", object_path):
            try:
                request(cleanup_path, method="DELETE", content_type="application/json")
            except SupabaseRequestError:
                pass
        raise
    return {"paper": papers[0], "job_id": job_id, "status": "pending", "message": "Paper saved. Extraction runs in the background; results require administrator review."}
