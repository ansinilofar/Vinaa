create or replace function public.admin_create_syllabus(
  p_subject_id uuid,
  p_version_label text,
  p_source_url text,
  p_units jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_version_id uuid;
  v_unit_id uuid;
  v_unit record;
begin
  if jsonb_typeof(p_units) is distinct from 'array' then
    raise exception 'Syllabus units must be a JSON array.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_units) < 1 or jsonb_array_length(p_units) > 20 then
    raise exception 'Syllabus must contain between 1 and 20 units.' using errcode = '22023';
  end if;

  insert into public.syllabus_versions(subject_id, version_label, source_url)
  values (p_subject_id, btrim(p_version_label), nullif(btrim(p_source_url), ''))
  returning id into v_version_id;

  for v_unit in
    select unit_number, title, coalesce(topics, '[]'::jsonb) as topics
    from jsonb_to_recordset(p_units) as x(unit_number smallint, title text, topics jsonb)
  loop
    if v_unit.unit_number < 1 or v_unit.unit_number > 20 or length(btrim(v_unit.title)) < 2 then
      raise exception 'Syllabus unit number or title is invalid.' using errcode = '22023';
    end if;
    if jsonb_typeof(v_unit.topics) is distinct from 'array' then
      raise exception 'Topics must be a JSON array.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_unit.topics) > 100 then
      raise exception 'Each unit may contain at most 100 topics.' using errcode = '22023';
    end if;

    insert into public.syllabus_units(syllabus_version_id, unit_number, title)
    values (v_version_id, v_unit.unit_number, btrim(v_unit.title))
    returning id into v_unit_id;

    insert into public.syllabus_topics(unit_id, title)
    select v_unit_id, btrim(topic.value)
    from jsonb_array_elements_text(v_unit.topics) as topic(value)
    where length(btrim(topic.value)) >= 2;
  end loop;

  return v_version_id;
end;
$$;

revoke all on function public.admin_create_syllabus(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_create_syllabus(uuid, text, text, jsonb) to service_role;
