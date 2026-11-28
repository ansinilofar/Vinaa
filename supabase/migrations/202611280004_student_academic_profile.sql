alter table public.student_profiles add column if not exists college_name text;
alter table public.student_profiles add column if not exists degree_name text;
alter table public.student_profiles add column if not exists department_name text;
alter table public.student_profiles add column if not exists regulation_name text;
alter table public.student_profiles add column if not exists semester_number smallint;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.student_profiles'::regclass
      and conname = 'student_profiles_semester_number_check'
  ) then
    alter table public.student_profiles
      add constraint student_profiles_semester_number_check check (semester_number between 1 and 12);
  end if;
end $$;

update public.student_profiles p
set college_name = coalesce(p.college_name, nullif(pg_catalog.left(pg_catalog.btrim(u.raw_user_meta_data ->> 'college_name'), 200), '')),
    degree_name = coalesce(p.degree_name, nullif(pg_catalog.left(pg_catalog.btrim(u.raw_user_meta_data ->> 'degree_name'), 100), '')),
    department_name = coalesce(p.department_name, nullif(pg_catalog.left(pg_catalog.btrim(u.raw_user_meta_data ->> 'department_name'), 200), '')),
    regulation_name = coalesce(p.regulation_name, nullif(pg_catalog.left(pg_catalog.btrim(u.raw_user_meta_data ->> 'regulation_name'), 100), '')),
    semester_number = coalesce(p.semester_number,
      case when u.raw_user_meta_data ->> 'semester_number' ~ '^(1[0-2]|[1-9])$'
        then (u.raw_user_meta_data ->> 'semester_number')::smallint else null end)
from auth.users u
where u.id = p.id;

create or replace function public.handle_new_student() returns trigger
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
