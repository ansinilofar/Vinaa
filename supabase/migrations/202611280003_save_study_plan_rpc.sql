create unique index if not exists study_plans_student_subject_uidx
  on public.study_plans(student_id, subject_id);

create or replace function public.save_study_plan(
  p_subject_id uuid,
  p_exam_date date,
  p_mode text,
  p_available_hours_per_day numeric,
  p_tasks jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_student_id uuid := auth.uid();
  v_plan_id uuid;
begin
  if v_student_id is null then
    raise exception 'Sign in to save a study plan.' using errcode = '42501';
  end if;
  if p_mode not in ('regular', 'quick_revision', 'last_minute') then
    raise exception 'Invalid study plan mode.' using errcode = '22023';
  end if;
  if p_available_hours_per_day <= 0 or p_available_hours_per_day > 16 then
    raise exception 'Available hours must be greater than 0 and no more than 16.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_tasks) <> 'array' then
    raise exception 'Study plan tasks must be a JSON array.' using errcode = '22023';
  end if;

  insert into public.study_plans(student_id, subject_id, exam_date, mode, available_hours_per_day)
  values (v_student_id, p_subject_id, p_exam_date, p_mode, p_available_hours_per_day)
  on conflict (student_id, subject_id) do update
    set exam_date = excluded.exam_date,
        mode = excluded.mode,
        available_hours_per_day = excluded.available_hours_per_day,
        updated_at = now()
  returning id into v_plan_id;

  delete from public.study_plan_tasks where plan_id = v_plan_id;

  insert into public.study_plan_tasks(plan_id, scheduled_for, title, estimated_minutes, status, question_id, unit_id)
  select v_plan_id, task.scheduled_for, task.title, task.estimated_minutes,
         coalesce(task.status, 'pending'), task.question_id, task.unit_id
  from jsonb_to_recordset(p_tasks) as task(
    scheduled_for date,
    title text,
    estimated_minutes integer,
    status text,
    question_id uuid,
    unit_id uuid
  );

  return v_plan_id;
end;
$$;

revoke all on function public.save_study_plan(uuid, date, text, numeric, jsonb) from public, anon;
grant execute on function public.save_study_plan(uuid, date, text, numeric, jsonb) to authenticated;
