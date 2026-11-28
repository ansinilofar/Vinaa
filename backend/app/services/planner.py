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
        if question.text not in request.completed_question_texts
    ]
    buckets: list[list[int]] = [[] for _ in range(days_available)]
    for offset, question_index in enumerate(pending):
        buckets[min(offset * days_available // max(1, len(pending)), days_available - 1)].append(question_index)

    tasks = [
        StudyTask(
            day=today + timedelta(days=day_index),
            question_indexes=indexes,
            suggested_hours=min(request.available_hours_per_day, max(0.5, len(indexes) * 0.25)) if indexes else 0,
        )
        for day_index, indexes in enumerate(buckets)
        if indexes
    ]
    return StudyPlanResponse(
        tasks=tasks,
        note="A deterministic draft spread across the available days. Review the workload and adjust it to your pace; the plan is not personalized with historical or academic data yet.",
    )
