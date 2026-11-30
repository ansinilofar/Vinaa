import hashlib
import json
from collections import defaultdict
from urllib.parse import quote

from app.services.supabase_rest import request


def rebuild_exact_groups(subject_id: str) -> int:
    rows = request(
        f"rest/v1/extracted_questions?select=id,normalized_text,question_papers!inner(exam_year,subject_id,status),question_analysis!inner(verification_status)&question_papers.subject_id=eq.{quote(subject_id)}&question_papers.status=eq.approved&question_analysis.verification_status=eq.verified"
    )
    grouped: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        normalized = row.get("normalized_text", "").strip()
        if normalized:
            grouped[normalized].append(row)

    repeated_groups = 0
    for normalized_text, occurrences in grouped.items():
        if len(occurrences) < 2:
            continue
        group_key = hashlib.sha256(normalized_text.encode("utf-8")).hexdigest()
        groups = request(
            f"rest/v1/question_groups?subject_id=eq.{quote(subject_id)}&group_type=eq.exact&group_key=eq.{group_key}&select=id&limit=1"
        )
        if groups:
            group_id = groups[0]["id"]
        else:
            created = request(
                "rest/v1/question_groups?on_conflict=subject_id,group_type,group_key&select=id",
                method="POST",
                body=json.dumps([{
                    "subject_id": subject_id,
                    "group_type": "exact",
                    "label": normalized_text,
                    "group_key": group_key,
                    "verification_status": "verified",
                }]).encode(),
                prefer="resolution=merge-duplicates,return=representation",
            )
            group_id = created[0]["id"]
        members = [{"group_id": group_id, "question_id": row["id"]} for row in occurrences]
        request(
            "rest/v1/question_group_members?on_conflict=group_id,question_id",
            method="POST",
            body=json.dumps(members).encode(),
            prefer="resolution=merge-duplicates,return=minimal",
        )
        repeated_groups += 1
    return repeated_groups
