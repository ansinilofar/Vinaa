import re
import unicodedata
from collections import defaultdict

from app.schemas import QuestionAnalysisResponse, QuestionInput, QuestionOccurrence


def normalize_question(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    text = re.sub(r"^\s*(?:question\s*)?\d{1,3}\s*[.) :]\s*", "", text)
    text = re.sub(r"\b\d{1,3}\s*marks?\b", "", text)
    text = re.sub(r"[^\w\s]", " ", text)
    return " ".join(text.split())


def exact_repetitions(questions: list[QuestionInput]) -> QuestionAnalysisResponse:
    occurrences: dict[str, list[int | None]] = defaultdict(list)
    for question in questions:
        normalized = normalize_question(question.text)
        if normalized:
            occurrences[normalized].append(question.exam_year)

    repeated = [
        QuestionOccurrence(
            normalized_text=text,
            frequency=len(years),
            years=sorted({year for year in years if year is not None}),
        )
        for text, years in occurrences.items()
        if len(years) > 1
    ]
    repeated.sort(key=lambda item: (-item.frequency, item.normalized_text))
    return QuestionAnalysisResponse(
        question_count=len(questions),
        exact_repetitions=repeated,
        note="Exact text matches after normalization only. Similar questions are not grouped; this is a historical trend, not an exam prediction.",
    )
