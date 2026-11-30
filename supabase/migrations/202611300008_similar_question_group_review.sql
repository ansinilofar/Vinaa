alter table public.question_groups
  add column if not exists reason text,
  add column if not exists confidence numeric(4,3) check (confidence between 0 and 1),
  add column if not exists verified_by uuid references auth.users(id),
  add column if not exists verified_at timestamptz;

