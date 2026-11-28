create extension if not exists pgcrypto;

create table public.universities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  country text not null default 'India',
  created_at timestamptz not null default now()
);
create table public.colleges (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  name text not null,
  created_at timestamptz not null default now(),
  unique (university_id, name)
);
create table public.degrees (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  name text not null,
  level text not null default 'UG',
  unique (university_id, name)
);
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  name text not null,
  code text,
  unique (university_id, name),
  unique (university_id, code)
);
create table public.regulations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  name text not null,
  unique (university_id, name)
);
create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  number smallint not null check (number between 1 and 12),
  name text,
  unique (number)
);
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id),
  degree_id uuid not null references public.degrees(id),
  department_id uuid not null references public.departments(id),
  regulation_id uuid not null references public.regulations(id),
  semester_id uuid not null references public.semesters(id),
  code text not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (university_id, regulation_id, code)
);
create table public.syllabus_versions (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  version_label text not null,
  source_url text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (subject_id, version_label)
);
create table public.syllabus_units (
  id uuid primary key default gen_random_uuid(),
  syllabus_version_id uuid not null references public.syllabus_versions(id) on delete cascade,
  unit_number smallint not null check (unit_number > 0),
  title text not null,
  description text,
  unique (syllabus_version_id, unit_number)
);
create table public.syllabus_topics (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.syllabus_units(id) on delete cascade,
  title text not null,
  description text
);
create table public.student_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  college_name text,
  degree_name text,
  department_name text,
  regulation_name text,
  semester_number smallint check (semester_number between 1 and 12),
  college_id uuid references public.colleges(id),
  degree_id uuid references public.degrees(id),
  department_id uuid references public.departments(id),
  regulation_id uuid references public.regulations(id),
  semester_id uuid references public.semesters(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.question_papers (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id),
  syllabus_version_id uuid references public.syllabus_versions(id),
  exam_year smallint check (exam_year between 1900 and 2200),
  exam_session text,
  paper_format text,
  source_name text,
  source_url text,
  permission_confirmed boolean not null default false,
  permission_confirmed_by uuid references auth.users(id),
  permission_confirmed_at timestamptz,
  storage_path text,
  content_sha256 text,
  status text not null default 'pending_review' check (status in ('pending_review','approved','rejected')),
  created_at timestamptz not null default now(),
  unique (subject_id, content_sha256)
);
insert into storage.buckets (id, name, public)
values ('question-papers', 'question-papers', false)
on conflict (id) do nothing;
create table public.extracted_questions (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.question_papers(id) on delete cascade,
  question_number text,
  parent_question_id uuid references public.extracted_questions(id),
  part text check (part in ('A','B','C')),
  marks numeric(5,2) check (marks >= 0),
  question_text text not null,
  normalized_text text not null,
  extraction_method text not null default 'text',
  created_at timestamptz not null default now()
);
create index extracted_questions_normalized_idx on public.extracted_questions(normalized_text);
create table public.question_analysis (
  question_id uuid primary key references public.extracted_questions(id) on delete cascade,
  syllabus_unit_id uuid references public.syllabus_units(id),
  topic_id uuid references public.syllabus_topics(id),
  confidence numeric(4,3) check (confidence between 0 and 1),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','needs_review','verified','rejected')),
  priority text check (priority in ('high','medium','low')),
  priority_reason jsonb not null default '{}'::jsonb,
  analyzed_at timestamptz,
  verified_by uuid references auth.users(id),
  verified_at timestamptz
);
create table public.question_groups (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id),
  group_type text not null check (group_type in ('exact','similar')),
  label text,
  group_key text,
  verification_status text not null default 'unverified',
  created_at timestamptz not null default now(),
  unique (subject_id, group_type, group_key)
);
create table public.question_group_members (
  group_id uuid not null references public.question_groups(id) on delete cascade,
  question_id uuid not null references public.extracted_questions(id) on delete cascade,
  primary key (group_id, question_id)
);
create table public.analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.question_papers(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create table public.student_question_progress (
  student_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.extracted_questions(id) on delete cascade,
  status text not null default 'not_started' check (status in ('not_started','completed','need_revision','difficult')),
  updated_at timestamptz not null default now(),
  primary key (student_id, question_id)
);
create table public.study_plans (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id),
  exam_date date,
  mode text not null default 'regular' check (mode in ('regular','quick_revision','last_minute')),
  available_hours_per_day numeric(4,2) not null check (available_hours_per_day > 0 and available_hours_per_day <= 16),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.study_plan_tasks (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.study_plans(id) on delete cascade,
  scheduled_for date not null,
  title text not null,
  estimated_minutes integer check (estimated_minutes > 0),
  status text not null default 'pending' check (status in ('pending','completed','skipped')),
  question_id uuid references public.extracted_questions(id),
  unit_id uuid references public.syllabus_units(id)
);
create table public.subject_history (
  student_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id),
  last_accessed_at timestamptz not null default now(),
  primary key (student_id, subject_id)
);
create table public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  model text,
  operation text not null,
  input_tokens integer,
  output_tokens integer,
  status text not null,
  created_at timestamptz not null default now()
);
create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  action text not null,
  table_name text not null,
  record_id uuid,
  created_at timestamptz not null default now()
);

create function public.handle_new_student() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.student_profiles(id, full_name, college_name, degree_name, department_name, regulation_name, semester_number)
  values (
    new.id,
    coalesce(nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''), 'Student'),
    nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'college_name'), 200), ''),
    nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'degree_name'), 100), ''),
    nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'department_name'), 200), ''),
    nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'regulation_name'), 100), ''),
    case when new.raw_user_meta_data ->> 'semester_number' ~ '^(1[0-2]|[1-9])$'
      then (new.raw_user_meta_data ->> 'semester_number')::smallint else null end
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    college_name = excluded.college_name,
    degree_name = excluded.degree_name,
    department_name = excluded.department_name,
    regulation_name = excluded.regulation_name,
    semester_number = excluded.semester_number;
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_student();

alter table public.universities enable row level security;
alter table public.colleges enable row level security;
alter table public.degrees enable row level security;
alter table public.departments enable row level security;
alter table public.regulations enable row level security;
alter table public.semesters enable row level security;
alter table public.subjects enable row level security;
alter table public.syllabus_versions enable row level security;
alter table public.syllabus_units enable row level security;
alter table public.syllabus_topics enable row level security;
alter table public.question_papers enable row level security;
alter table public.extracted_questions enable row level security;
alter table public.question_analysis enable row level security;
alter table public.question_groups enable row level security;
alter table public.question_group_members enable row level security;
alter table public.analysis_jobs enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.admin_users enable row level security;
alter table public.audit_logs enable row level security;

create policy "Public reads academic catalog" on public.universities for select using (true);
create policy "Public reads colleges" on public.colleges for select using (true);
create policy "Public reads degrees" on public.degrees for select using (true);
create policy "Public reads departments" on public.departments for select using (true);
create policy "Public reads regulations" on public.regulations for select using (true);
create policy "Public reads semesters" on public.semesters for select using (true);
create policy "Public reads subjects" on public.subjects for select using (true);
create policy "Public reads syllabus versions" on public.syllabus_versions for select using (approved_at is not null);
create policy "Public reads syllabus units" on public.syllabus_units for select using (
  exists (select 1 from public.syllabus_versions v where v.id = syllabus_version_id and v.approved_at is not null)
);
create policy "Public reads syllabus topics" on public.syllabus_topics for select using (
  exists (select 1 from public.syllabus_units u join public.syllabus_versions v on v.id = u.syllabus_version_id where u.id = unit_id and v.approved_at is not null)
);
create policy "Public reads approved papers" on public.question_papers for select using (status = 'approved');
create policy "Public reads questions from approved papers" on public.extracted_questions for select using (
  exists (select 1 from public.question_papers p where p.id = paper_id and p.status = 'approved')
);
create policy "Public reads verified question analysis" on public.question_analysis for select using (
  verification_status = 'verified' and exists (select 1 from public.extracted_questions q join public.question_papers p on p.id = q.paper_id where q.id = question_id and p.status = 'approved')
);
create policy "Public reads verified groups" on public.question_groups for select using (verification_status = 'verified');
create policy "Public reads members of verified groups" on public.question_group_members for select using (
  exists (select 1 from public.question_groups g where g.id = group_id and g.verification_status = 'verified')
);
create policy "Admins read jobs" on public.analysis_jobs for select using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins read AI usage logs" on public.ai_usage_logs for select using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage catalog" on public.universities for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage colleges" on public.colleges for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage degrees" on public.degrees for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage departments" on public.departments for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage regulations" on public.regulations for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage semesters" on public.semesters for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage subjects" on public.subjects for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage syllabus versions" on public.syllabus_versions for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage syllabus units" on public.syllabus_units for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage syllabus topics" on public.syllabus_topics for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage papers" on public.question_papers for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage questions" on public.extracted_questions for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage analysis" on public.question_analysis for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage groups" on public.question_groups for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage group members" on public.question_group_members for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins manage jobs" on public.analysis_jobs for all using (exists (select 1 from public.admin_users a where a.user_id = auth.uid())) with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins view admin list" on public.admin_users for select using (user_id = auth.uid());
create policy "Admins view audit logs" on public.audit_logs for select using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
create policy "Admins write audit logs" on public.audit_logs for insert with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));

alter table public.student_profiles enable row level security;
alter table public.student_question_progress enable row level security;
alter table public.study_plans enable row level security;
alter table public.study_plan_tasks enable row level security;
alter table public.subject_history enable row level security;
create policy "Students manage own profile" on public.student_profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Students manage own progress" on public.student_question_progress for all using (auth.uid() = student_id) with check (auth.uid() = student_id);
create policy "Students manage own plans" on public.study_plans for all using (auth.uid() = student_id) with check (auth.uid() = student_id);
create policy "Students manage tasks in own plans" on public.study_plan_tasks for all using (
  exists (select 1 from public.study_plans p where p.id = plan_id and p.student_id = auth.uid())
) with check (
  exists (select 1 from public.study_plans p where p.id = plan_id and p.student_id = auth.uid())
);
create policy "Students manage own history" on public.subject_history for all using (auth.uid() = student_id) with check (auth.uid() = student_id);
