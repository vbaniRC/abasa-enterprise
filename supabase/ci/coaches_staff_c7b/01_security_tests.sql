-- Isolated C7b license tests. Synthetic identities only.

create or replace function private.c7b_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('role', 'authenticated', true);
end;
$$;

do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_admin uuid := '00000000-0000-4000-8000-000000000002';
  v_coach uuid := '00000000-0000-4000-8000-000000000003';
  v_member uuid := '00000000-0000-4000-8000-000000000005';
  v_owner_coach uuid := '00000000-0000-4000-8000-000000000006';
  v_admin_b uuid := '00000000-0000-4000-8000-000000000007';
  v_coach_a uuid := '10000000-0000-4000-8000-000000000003';
  v_coach_b uuid := '10000000-0000-4000-8000-000000000008';
  v_result jsonb;
  v_license uuid;
  v_renewed uuid;
  v_document uuid;
  v_today date;
  v_count integer;
begin
  perform private.c7b_as(v_coach);
  v_result := public.create_coach_license(
    v_coach_a, 'Pool safety', 'Qualification', 'City office', null,
    '2026-01-01', '2027-01-01', null, false
  );
  if coalesce(v_result ->> 'code', '') <> 'forbidden' then
    raise exception 'CASE_COACH_CREATE_FAIL %', v_result;
  end if;

  perform private.c7b_as(v_member);
  v_result := public.list_coach_licenses();
  if coalesce(v_result ->> 'code', '') <> 'forbidden' then
    raise exception 'CASE_MEMBER_LIST_FAIL %', v_result;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  v_result := public.list_coach_licenses();
  if coalesce(v_result ->> 'code', '') <> 'unauthenticated' then
    raise exception 'CASE_ANON_LIST_FAIL %', v_result;
  end if;

  perform private.c7b_as(v_admin_b);
  v_result := public.create_coach_license(
    v_coach_a, 'Pool safety', 'Qualification', 'City office', null,
    '2026-01-01', '2027-01-01', null, false
  );
  if coalesce(v_result ->> 'code', '') <> 'cross_club' then
    raise exception 'CASE_CROSS_CLUB_FAIL %', v_result;
  end if;

  perform private.c7b_as(v_admin);
  v_result := public.create_coach_license(
    v_coach_a, 'Pool safety', 'Qualification', 'City office', 'LIC-1',
    '2026-06-01', '2026-05-01', null, false
  );
  if coalesce(v_result ->> 'code', '') <> 'invalid_dates' then
    raise exception 'CASE_DATE_RANGE_FAIL %', v_result;
  end if;

  v_result := public.create_coach_license(
    v_coach_a, 'First aid', 'Certificate', 'Red Cross', null,
    '2026-01-15', null, 'No expiry', false
  );
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_CREATE_FAIL %', v_result;
  end if;
  v_license := (v_result ->> 'license_id')::uuid;

  v_result := public.create_coach_license(
    v_coach_a, 'First aid', 'Certificate', 'Red Cross', null,
    '2026-01-15', null, null, false
  );
  if coalesce(v_result ->> 'code', '') <> 'duplicate' then
    raise exception 'CASE_DUPLICATE_FAIL %', v_result;
  end if;

  v_result := public.create_coach_license(
    v_coach_a, 'Safeguarding', 'Qualification', 'National body', 'SG-9',
    '2025-01-01', (current_date + 10),
    null, false
  );
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_SECOND_LICENSE_FAIL %', v_result;
  end if;

  perform private.c7b_as(v_owner);
  v_result := public.update_coach_license(
    v_license, 'First aid level 2', 'Certificate', 'Red Cross', null,
    '2026-01-15', null, 'Updated', false
  );
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_UPDATE_FAIL %', v_result;
  end if;

  perform private.c7b_as(v_owner_coach);
  v_result := public.renew_coach_license(
    v_license, '2027-01-15', '2028-01-15', null, null, 'Annual renewal'
  );
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_RENEW_FAIL %', v_result;
  end if;
  v_renewed := (v_result ->> 'license_id')::uuid;

  if not exists (
    select 1 from public.coach_licenses
    where id = v_license and name = 'First aid level 2'
  ) then
    raise exception 'CASE_HISTORY_PRESERVED_FAIL';
  end if;

  if not exists (
    select 1 from public.coach_licenses
    where id = v_renewed and predecessor_license_id = v_license
  ) then
    raise exception 'CASE_RENEW_LINK_FAIL';
  end if;

  v_result := public.renew_coach_license(
    v_license, '2027-01-15', '2028-01-15', null, null, 'Annual renewal'
  );
  if coalesce(v_result ->> 'code', '') <> 'duplicate' then
    raise exception 'CASE_RENEW_DUPLICATE_FAIL %', v_result;
  end if;

  v_result := public.register_coach_license_document(
    v_renewed,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/' || v_coach_a::text || '/' || v_renewed::text || '/doc-1-license.pdf',
    'license.pdf',
    'application/pdf',
    1200,
    null
  );
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_DOCUMENT_FAIL %', v_result;
  end if;
  v_document := (v_result ->> 'document_id')::uuid;

  v_result := public.register_coach_license_document(
    v_renewed,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/' || v_coach_a::text || '/' || v_renewed::text || '/doc-2-license.pdf',
    'license.pdf',
    'application/pdf',
    1200,
    null
  );
  if coalesce(v_result ->> 'code', '') <> 'invalid_path' then
    raise exception 'CASE_PATH_FAIL %', v_result;
  end if;

  v_result := public.archive_coach_license(v_license, 'Replaced by renewal');
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_ARCHIVE_FAIL %', v_result;
  end if;

  v_result := public.list_coach_licenses(v_coach_a, null, null, null, 'current', 1, 50);
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_LIST_FAIL %', v_result;
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_result -> 'licenses') as item
    where item ->> 'id' = v_license::text
  ) then
    raise exception 'CASE_ARCHIVE_LIST_FAIL';
  end if;

  perform private.c7b_as(v_owner_coach);
  v_result := public.list_coach_licenses(v_coach_a, 'expiring_soon', null, null, 'current', 1, 50);
  if coalesce(v_result ->> 'ok', '') <> 'true' then
    raise exception 'CASE_STATUS_LIST_FAIL %', v_result;
  end if;
  if jsonb_array_length(v_result -> 'licenses') < 1 then
    raise exception 'CASE_EXPIRING_SOON_FAIL %', v_result;
  end if;

  v_result := public.get_coach_license(v_renewed);
  if coalesce(v_result -> 'license' ->> 'status', '') <> 'active' then
    raise exception 'CASE_ACTIVE_STATUS_FAIL %', v_result;
  end if;

  v_result := public.get_coach_license(v_license);
  if coalesce(v_result -> 'license' ->> 'status', '') <> 'no_expiration' then
    raise exception 'CASE_NO_EXPIRY_STATUS_FAIL %', v_result;
  end if;

  reset role;
  begin
    update public.coach_license_audit set reason = 'tamper' where license_id = v_license;
    raise exception 'CASE_AUDIT_UPDATE_FAIL';
  exception
    when others then
      if sqlerrm = 'CASE_AUDIT_UPDATE_FAIL' then
        raise;
      end if;
  end;

  select count(*) into v_count
  from public.coach_license_audit
  where license_id in (v_license, v_renewed);
  if v_count < 4 then
    raise exception 'CASE_AUDIT_COUNT_FAIL %', v_count;
  end if;

  perform private.c7b_as(v_coach);
  v_result := public.get_coach_license_document_access(v_document);
  if coalesce(v_result ->> 'code', '') <> 'forbidden' then
    raise exception 'CASE_COACH_DOCUMENT_FAIL %', v_result;
  end if;

  perform private.c7b_as(v_admin_b);
  v_result := public.get_coach_license(v_renewed);
  if coalesce(v_result ->> 'code', '') <> 'not_found' then
    raise exception 'CASE_CROSS_READ_FAIL %', v_result;
  end if;

  v_result := public.get_coach_license_document_access(v_document);
  if coalesce(v_result ->> 'code', '') <> 'not_found' then
    raise exception 'CASE_CROSS_DOCUMENT_FAIL %', v_result;
  end if;

  if exists (select 1 from public.training_session_coaches where revoked_at is not null) then
    raise exception 'CASE_ASSIGNMENT_CHANGED';
  end if;

  raise notice 'PASS C7b license lifecycle, authorization, status, documents, and audit';
end $$;
