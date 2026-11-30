create or replace function public.handle_new_student() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_subject_id uuid;
  v_degree_id uuid;
  v_department_id uuid;
  v_regulation_id uuid;
  v_semester_id uuid;
  v_degree_name text;
  v_department_name text;
  v_regulation_name text;
  v_semester_number smallint;
begin
  if coalesce(new.raw_user_meta_data ->> 'academic_subject_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_subject_id := (new.raw_user_meta_data ->> 'academic_subject_id')::uuid;
    select s.degree_id, s.department_id, s.regulation_id, s.semester_id,
           d.name, dep.name, r.name, sem.number
      into v_degree_id, v_department_id, v_regulation_id, v_semester_id,
           v_degree_name, v_department_name, v_regulation_name, v_semester_number
      from public.subjects s
      join public.degrees d on d.id = s.degree_id
      join public.departments dep on dep.id = s.department_id
      join public.regulations r on r.id = s.regulation_id
      join public.semesters sem on sem.id = s.semester_id
     where s.id = v_subject_id;
  end if;

  insert into public.student_profiles(
    id, full_name, college_name, degree_name, department_name, regulation_name,
    semester_number, degree_id, department_id, regulation_id, semester_id
  ) values (
    new.id,
    coalesce(nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''), 'Student'),
    nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'college_name'), 200), ''),
    coalesce(v_degree_name, nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'degree_name'), 100), '')),
    coalesce(v_department_name, nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'department_name'), 200), '')),
    coalesce(v_regulation_name, nullif(pg_catalog.left(pg_catalog.btrim(new.raw_user_meta_data ->> 'regulation_name'), 100), '')),
    coalesce(v_semester_number,
      case when new.raw_user_meta_data ->> 'semester_number' ~ '^(1[0-2]|[1-9])$'
        then (new.raw_user_meta_data ->> 'semester_number')::smallint else null end),
    v_degree_id, v_department_id, v_regulation_id, v_semester_id
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    college_name = excluded.college_name,
    degree_name = excluded.degree_name,
    department_name = excluded.department_name,
    regulation_name = excluded.regulation_name,
    semester_number = excluded.semester_number,
    degree_id = excluded.degree_id,
    department_id = excluded.department_id,
    regulation_id = excluded.regulation_id,
    semester_id = excluded.semester_id;
  return new;
end;
$$;
