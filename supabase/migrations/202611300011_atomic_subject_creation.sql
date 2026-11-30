create or replace function public.admin_create_subject(
  p_university_name text,
  p_degree_name text,
  p_degree_level text,
  p_department_name text,
  p_department_code text,
  p_regulation_name text,
  p_semester_number smallint,
  p_subject_code text,
  p_subject_name text
) returns table(id uuid, code text, name text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_university_id uuid;
  v_degree_id uuid;
  v_department_id uuid;
  v_regulation_id uuid;
  v_semester_id uuid;
begin
  if length(btrim(p_university_name)) < 2 or length(btrim(p_university_name)) > 200
    or length(btrim(p_degree_name)) < 2 or length(btrim(p_degree_name)) > 100
    or p_degree_level not in ('UG', 'PG')
    or length(btrim(p_department_name)) < 2 or length(btrim(p_department_name)) > 200
    or (p_department_code is not null and length(btrim(p_department_code)) > 24)
    or length(btrim(p_regulation_name)) < 2 or length(btrim(p_regulation_name)) > 100
    or p_semester_number < 1 or p_semester_number > 12
    or length(btrim(p_subject_code)) < 2 or length(btrim(p_subject_code)) > 32
    or length(btrim(p_subject_name)) < 2 or length(btrim(p_subject_name)) > 240 then
    raise exception 'Academic subject fields are invalid.' using errcode = '22023';
  end if;

  insert into public.universities(name)
  values (btrim(p_university_name))
  on conflict (name) do update set name = excluded.name
  returning universities.id into v_university_id;

  insert into public.degrees(university_id, name, level)
  values (v_university_id, btrim(p_degree_name), p_degree_level)
  on conflict (university_id, name) do update set level = excluded.level
  returning degrees.id into v_degree_id;

  insert into public.departments(university_id, name, code)
  values (v_university_id, btrim(p_department_name), nullif(btrim(p_department_code), ''))
  on conflict (university_id, name) do update set code = excluded.code
  returning departments.id into v_department_id;

  insert into public.regulations(university_id, name)
  values (v_university_id, btrim(p_regulation_name))
  on conflict (university_id, name) do update set name = excluded.name
  returning regulations.id into v_regulation_id;

  insert into public.semesters(number)
  values (p_semester_number)
  on conflict (number) do update set number = excluded.number
  returning semesters.id into v_semester_id;

  return query
  insert into public.subjects(university_id, degree_id, department_id, regulation_id, semester_id, code, name)
  values (v_university_id, v_degree_id, v_department_id, v_regulation_id, v_semester_id, upper(btrim(p_subject_code)), btrim(p_subject_name))
  on conflict (university_id, regulation_id, code) do update
    set degree_id = excluded.degree_id,
        department_id = excluded.department_id,
        semester_id = excluded.semester_id,
        name = excluded.name
  returning subjects.id, subjects.code, subjects.name;
end;
$$;

revoke all on function public.admin_create_subject(text, text, text, text, text, text, smallint, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_subject(text, text, text, text, text, text, smallint, text, text) to service_role;
