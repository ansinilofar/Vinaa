alter table public.question_papers
  add column if not exists permission_confirmed boolean not null default false;
alter table public.question_papers
  add column if not exists permission_confirmed_by uuid references auth.users(id);
alter table public.question_papers
  add column if not exists permission_confirmed_at timestamptz;
