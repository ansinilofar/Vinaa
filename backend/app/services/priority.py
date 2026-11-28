from collections import Counter
import json
from urllib.parse import quote

from app.services.supabase_rest import request


def score_question(*, frequency: int, exam_years: list[int], recent_years: set[int], has_verified_unit: bool, marks: float | None) -> tuple[str, float, list[str]]:
    """Transparent heuristic for ordering revision; never an exam prediction."""
    score = 0.0
    reasons: list[str] = []

    if frequency >= 4:
        score += 0.40
        reasons.append(f"Exact wording appears {frequency} times in the available verified papers (+0.40).")
    elif frequency == 3:
        score += 0.35
        reasons.append("Exact wording appears 3 times in the available verified papers (+0.35).")
    elif frequency == 2:
        score += 0.25
        reasons.append("Exact wording appears 2 times in the available verified papers (+0.25).")
    else:
        reasons.append("No exact repeat was found in the available verified papers.")

    if has_verified_unit:
        score += 0.20
        reasons.append("Mapped to a verified syllabus unit (+0.20).")

    if any(year in recent_years for year in exam_years):
        score += 0.15
        reasons.append("Appeared within the latest 3 years represented in the available dataset (+0.15).")

    if marks is not None:
        if marks >= 13:
            score += 0.20
            reasons.append(f"Carries {marks:g} marks (+0.20).")
        elif marks >= 8:
            score += 0.10
            reasons.append(f"Carries {marks:g} marks (+0.10).")

    score = round(score, 2)
    priority = "high" if score >= 0.55 else "medium" if score >= 0.30 else "low"
    return priority, score, reasons


def build_frequency_index(rows: list[dict]) -> tuple[Counter[str], dict[str, list[int]], set[int]]:
    frequencies: Counter[str] = Counter()
    years_by_text: dict[str, list[int]] = {}
    all_years: list[int] = []
    for row in rows:
        normalized = (row.get("normalized_text") or "").strip()
        if not normalized:
            continue
        frequencies[normalized] += 1
        paper = row.get("question_papers") or {}
        if isinstance(paper, list):
            paper = paper[0] if paper else {}
        year = paper.get("exam_year")
        if isinstance(year, int):
            years_by_text.setdefault(normalized, []).append(year)
            all_years.append(year)
        else:
            years_by_text.setdefault(normalized, [])
    recent_years = set(sorted(set(all_years), reverse=True)[:3])
    return frequencies, years_by_text, recent_years


def recompute_subject_priorities(subject_id: str) -> int:
    rows = request(
        "rest/v1/extracted_questions?select=id,normalized_text,marks,question_papers!inner(exam_year,subject_id,status),question_analysis!inner(verification_status,syllabus_unit_id,priority,priority_reason)"
        f"&question_papers.subject_id=eq.{quote(subject_id)}&question_papers.status=eq.approved&question_analysis.verification_status=eq.verified"
    )
    frequencies, years_by_text, recent_years = build_frequency_index(rows)
    updates = []
    for row in rows:
        analysis = row.get("question_analysis") or {}
        if isinstance(analysis, list):
            analysis = analysis[0] if analysis else {}
        reason = analysis.get("priority_reason") or {}
        source = reason.get("priority_source")
        # Preserve explicit reviewer decisions, including older rows without source metadata.
        if source == "administrator" or (source is None and analysis.get("priority")):
            continue
        normalized = (row.get("normalized_text") or "").strip()
        years = years_by_text.get(normalized, [])
        priority, score, explanation = score_question(
            frequency=frequencies[normalized],
            exam_years=years,
            recent_years=recent_years,
            has_verified_unit=bool(analysis.get("syllabus_unit_id")),
            marks=row.get("marks"),
        )
        next_reason = {key: value for key, value in reason.items() if key == "ai_suggestion_rationale"}
        next_reason.update({"priority_source": "engine", "priority_score": score, "explanation": explanation})
        updates.append({"question_id": row["id"], "priority": priority, "priority_reason": next_reason})

    for offset in range(0, len(updates), 250):
        request(
            "rest/v1/question_analysis?on_conflict=question_id",
            method="POST",
            body=json.dumps(updates[offset : offset + 250]).encode(),
            prefer="resolution=merge-duplicates,return=minimal",
        )
    return len(updates)
