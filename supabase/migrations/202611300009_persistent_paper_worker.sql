alter table public.analysis_jobs
  add column if not exists attempt_count integer not null default 0 check (attempt_count >= 0),
  add column if not exists locked_at timestamptz;

create index if not exists analysis_jobs_claim_idx
  on public.analysis_jobs(status, created_at)
  where status in ('pending', 'processing');

create or replace function public.claim_analysis_job()
returns table(job_id uuid, paper_id uuid, storage_path text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job_id uuid;
  v_paper_id uuid;
  v_storage_path text;
begin
  update public.analysis_jobs j
  set status = 'failed', error_code = 'WORKER_RETRIES_EXHAUSTED', completed_at = now(), locked_at = null
  where j.status = 'processing'
    and j.attempt_count >= 3
    and (j.locked_at is null or j.locked_at < now() - interval '1 hour');
  update public.analysis_jobs j
  set status = 'failed', error_code = 'WORKER_RETRIES_EXHAUSTED', completed_at = now(), locked_at = null
  where j.status = 'pending' and j.attempt_count >= 3;

  select j.id, j.paper_id, p.storage_path
  into v_job_id, v_paper_id, v_storage_path
  from public.analysis_jobs j
  join public.question_papers p on p.id = j.paper_id
  where j.attempt_count < 3
    and (
      j.status = 'pending'
      or (j.status = 'processing' and (j.locked_at is null or j.locked_at < now() - interval '1 hour'))
    )
  order by j.created_at
  limit 1
  for update of j skip locked;

  if not found then
    return;
  end if;

  update public.analysis_jobs j
  set status = 'processing', attempt_count = j.attempt_count + 1, locked_at = now(), error_code = null
  where j.id = v_job_id;

  return query select v_job_id, v_paper_id, v_storage_path;
end;
$$;

revoke all on function public.claim_analysis_job() from public, anon, authenticated;
grant execute on function public.claim_analysis_job() to service_role;
