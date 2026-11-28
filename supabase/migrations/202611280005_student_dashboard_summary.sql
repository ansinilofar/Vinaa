create or replace function public.get_student_dashboard()
returns table (
  subject_id uuid,
  subject_code text,
  subject_name text,
  department_name text,
  regulation_name text,
  last_accessed_at timestamptz,
  total_questions bigint,
  completed_questions bigint,
  need_revision_questions bigint,
  difficult_questions bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with verified_questions as (
    select p.subject_id, q.id as question_id
    from public.question_papers p
    join public.extracted_questions q on q.paper_id = p.id
    join public.question_analysis a on a.question_id = q.id and a.verification_status = 'verified'
    where p.status = 'approved'
  )
  select
    s.id,
    s.code,
    s.name,
    d.name,
    r.name,
    h.last_accessed_at,
    count(vq.question_id),
    count(vq.question_id) filter (where progress.status = 'completed'),
    count(vq.question_id) filter (where progress.status = 'need_revision'),
    count(vq.question_id) filter (where progress.status = 'difficult')
  from public.subject_history h
  join public.subjects s on s.id = h.subject_id
  left join public.departments d on d.id = s.department_id
  left join public.regulations r on r.id = s.regulation_id
  left join verified_questions vq on vq.subject_id = s.id
  left join public.student_question_progress progress
    on progress.question_id = vq.question_id and progress.student_id = auth.uid()
  where h.student_id = auth.uid()
  group by s.id, s.code, s.name, d.name, r.name, h.last_accessed_at
  order by h.last_accessed_at desc
$$;

revoke all on function public.get_student_dashboard() from public, anon;
grant execute on function public.get_student_dashboard() to authenticated;
