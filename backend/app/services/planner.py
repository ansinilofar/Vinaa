from datetime import date, timedelta

from app.schemas import StudyPlanRequest, StudyPlanResponse, StudyTask


def create_plan(request: StudyPlanRequest) -> StudyPlanResponse:
    today = date.today()
    if request.exam_date < today:
        return StudyPlanResponse(tasks=[], note="The exam date has passed. Update the date to draft a preparation plan.")
    days_available = max(1, (request.exam_date - today).days)
    pending = [
        index
        for index, question in enumerate(request.questions)
        if question.question_id not in request.completed_question_ids
        and question.text not in request.completed_question_texts
    ]
    progress_rank = {"difficult": 0, "need_revision": 1, "not_started": 2, None: 3}
    priority_rank = {"high": 0, "medium": 1, "low": 2, None: 3}
    pending.sort(key=lambda index: (
        progress_rank.get(request.questions[index].progress_status, 3),
        priority_rank.get(request.questions[index].priority, 3),
        -(request.questions[index].marks or 0),
    ))
    if not pending:
        return StudyPlanResponse(tasks=[], note="All verified questions are marked completed. Review questions marked for revision or difficult in your question list.")
    daily_capacity = max(1, int(request.available_hours_per_day * 4))
    capacity_sessions = (len(pending) + daily_capacity - 1) // daily_capacity
    if request.mode == "quick_revision":
        session_count = min(days_available, max(capacity_sessions, (len(pending) + 5) // 6))
    elif request.mode == "last_minute":
        session_count = min(days_available, max(capacity_sessions, min(3, (len(pending) + 9) // 10)))
    else:
        session_count = min(days_available, max(capacity_sessions, min(days_available, len(pending))))
    if request.mode == "regular":
        session_days = [round(index * (days_available - 1) / max(1, session_count - 1)) for index in range(session_count)]
    else:
        session_days = list(range(days_available - session_count, days_available))
    buckets: list[list[int]] = [[] for _ in range(session_count)]
    for offset, question_index in enumerate(pending):
        buckets[min(offset * session_count // len(pending), session_count - 1)].append(question_index)

    tasks = [
        StudyTask(
            day=today + timedelta(days=session_days[day_index]),
            question_indexes=indexes,
            suggested_hours=round(len(indexes) * 0.25, 2),
        )
        for day_index, indexes in enumerate(buckets)
        if indexes
    ]
    overloaded = any(len(indexes) * 0.25 > request.available_hours_per_day for indexes in buckets)
    note = (
        f"A deterministic {request.mode.replace('_', ' ')} draft prioritizing difficult and revision questions, then historical priority and marks. "
        "Historical frequency is not an exam prediction."
    )
    if overloaded:
        note += " At least one day exceeds your stated study hours; increase available time or make a shorter question list."
    return StudyPlanResponse(
        tasks=tasks,
        note=note,
    )
