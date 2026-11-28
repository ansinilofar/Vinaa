alter table public.ai_usage_logs enable row level security;

drop policy if exists "Admins read AI usage logs" on public.ai_usage_logs;
create policy "Admins read AI usage logs"
  on public.ai_usage_logs
  for select
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
