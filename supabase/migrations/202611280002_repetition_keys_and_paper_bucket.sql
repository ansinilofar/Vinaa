alter table public.question_groups add column if not exists group_key text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.question_groups'::regclass
      and conname = 'question_groups_subject_id_group_type_group_key_key'
  ) then
    alter table public.question_groups
      add constraint question_groups_subject_id_group_type_group_key_key
      unique (subject_id, group_type, group_key);
  end if;
end $$;

insert into storage.buckets (id, name, public)
values ('question-papers', 'question-papers', false)
on conflict (id) do nothing;
