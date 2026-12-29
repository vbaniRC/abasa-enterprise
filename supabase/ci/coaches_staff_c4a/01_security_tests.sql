-- Isolated C4a work-hours security and lifecycle tests. Synthetic identities only.

create or replace function private.c4a_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

create or replace function private.c4a_save(
  p_actor uuid,
  p_record uuid,
  p_coach uuid,
  p_session uuid,
  p_date date,
  p_start time,
  p_end time,
  p_type text,
  p_description text
)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c4a_as(p_actor);
  set local role authenticated;
  v_result := public.save_coach_work_draft(
    p_record, p_coach, p_session, p_date, p_start, p_end, p_type, p_description
  );
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c4a_submit(p_actor uuid, p_record uuid)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c4a_as(p_actor);
  set local role authenticated;
  v_result := public.submit_coach_work_record(p_record);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c4a_approve(p_actor uuid, p_record uuid)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c4a_as(p_actor);
  set local role authenticated;
  v_result := public.approve_coach_work_record(p_record);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c4a_reject(p_actor uuid, p_record uuid, p_reason text)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c4a_as(p_actor);
  set local role authenticated;
  v_result := public.reject_coach_work_record(p_record, p_reason);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_admin uuid := '00000000-0000-4000-8000-000000000002';
  v_coach_a uuid := '00000000-0000-4000-8000-000000000003';
  v_coach_b uuid := '00000000-0000-4000-8000-000000000004';
  v_member uuid := '00000000-0000-4000-8000-000000000005';
  v_owner_coach uuid := '00000000-0000-4000-8000-000000000006';
  v_admin_b uuid := '00000000-0000-4000-8000-000000000007';
  v_coach_club_b uuid := '00000000-0000-4000-8000-000000000008';
  v_hr_a uuid := '10000000-0000-4000-8000-000000000003';
  v_hr_b uuid := '10000000-0000-4000-8000-000000000004';
  v_hr_owner_coach uuid := '10000000-0000-4000-8000-000000000006';
  v_hr_club_b uuid := '10000000-0000-4000-8000-000000000008';
  v_session_a uuid := '20000000-0000-4000-8000-000000000001';
  v_session_b uuid := '20000000-0000-4000-8000-000000000002';
  v_result jsonb;
  v_record uuid;
  v_record_b uuid;
  v_other uuid;
  v_count integer;
  v_duration integer;
  v_status text;
  v_audit integer;
begin
  -- 1. Coach creates draft
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_a, v_session_a, '2026-12-20', '18:00', '19:30', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE1_FAIL coach draft: %', v_result;
  end if;
  v_record := (v_result->'record'->>'id')::uuid;
  if (v_result->'record'->>'status') <> 'draft' then
    raise exception 'CASE1_FAIL expected draft';
  end if;
  raise notice 'PASS 1 coach creates draft';

  -- 2. Coach edits own draft
  v_result := private.c4a_save(
    v_coach_a, v_record, v_hr_a, v_session_a, '2026-12-20', '18:05', '19:40', 'TRAINING', 'Actual times'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE2_FAIL coach edit: %', v_result;
  end if;
  if (v_result->'record'->>'duration_minutes')::integer <> 95 then
    raise exception 'CASE2_FAIL duration after edit %', v_result->'record'->>'duration_minutes';
  end if;
  raise notice 'PASS 2 coach edits own draft';

  -- 9. Duration including midnight
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_a, null, '2026-12-21', '22:00', '01:00', 'OTHER', 'Overnight club duty'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE9_FAIL overnight: %', v_result;
  end if;
  v_other := (v_result->'record'->>'id')::uuid;
  if (v_result->'record'->>'duration_minutes')::integer <> 180 then
    raise exception 'CASE9_FAIL overnight duration %', v_result->'record'->>'duration_minutes';
  end if;
  raise notice 'PASS 9 actual duration including midnight';

  -- 11. OTHER requires description
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_a, null, '2026-12-21', '10:00', '11:00', 'OTHER', '  '
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE11_FAIL OTHER without description succeeded';
  end if;
  raise notice 'PASS 11 OTHER work requires description';

  -- Zero duration rejected
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_a, null, '2026-12-21', '10:00', '10:00', 'OTHER', 'Zero duration'
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_ZERO_FAIL zero duration succeeded';
  end if;
  raise notice 'PASS zero duration is rejected';

  -- 3. Coach submits work
  v_result := private.c4a_submit(v_coach_a, v_record);
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->'record'->>'status') <> 'submitted' then
    raise exception 'CASE3_FAIL submit: %', v_result;
  end if;
  raise notice 'PASS 3 coach submits work';

  -- Coach cannot silently edit submitted work
  v_result := private.c4a_save(
    v_coach_a, v_record, v_hr_a, v_session_a, '2026-12-20', '18:00', '19:00', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_LOCK_FAIL submitted record was edited';
  end if;
  raise notice 'PASS submitted records cannot be silently edited';

  -- 4. Coach cannot approve
  v_result := private.c4a_approve(v_coach_a, v_record);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC4_FAIL coach approved work';
  end if;
  raise notice 'PASS security coach cannot approve';

  -- 4 functional. Manager approves work
  v_result := private.c4a_approve(v_admin, v_record);
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->'record'->>'status') <> 'approved' then
    raise exception 'CASE4_FAIL approve: %', v_result;
  end if;
  raise notice 'PASS 4 manager approves work';

  -- 8. Approved records remain protected
  v_result := private.c4a_save(
    v_coach_a, v_record, v_hr_a, v_session_a, '2026-12-20', '18:00', '19:00', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE8_FAIL approved record edited by coach';
  end if;
  v_result := private.c4a_submit(v_coach_a, v_record);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE8_FAIL approved record resubmitted';
  end if;
  raise notice 'PASS 8 approved records remain protected';

  -- 12. Two coaches can record the same session
  v_result := private.c4a_save(
    v_coach_b, null, v_hr_b, v_session_a, '2026-12-20', '18:10', '19:20', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE12_FAIL second coach: %', v_result;
  end if;
  v_record_b := (v_result->'record'->>'id')::uuid;
  raise notice 'PASS 12 two coaches record the same session';

  -- Duplicate session record rejected
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_a, v_session_a, '2026-12-20', '18:00', '19:00', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_DUP_FAIL duplicate session record succeeded';
  end if;
  raise notice 'PASS duplicate coach/session records are prevented';

  -- 5/6/7 reject, correct, resubmit
  v_result := private.c4a_submit(v_coach_b, v_record_b);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE5_PREP_FAIL %', v_result;
  end if;
  v_result := private.c4a_reject(v_admin, v_record_b, 'no');
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE5_FAIL short rejection reason accepted';
  end if;
  v_result := private.c4a_reject(v_admin, v_record_b, 'End time is incorrect');
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->'record'->>'status') <> 'rejected' then
    raise exception 'CASE5_FAIL reject: %', v_result;
  end if;
  raise notice 'PASS 5 manager rejects work with reason';

  v_result := private.c4a_save(
    v_coach_b, v_record_b, v_hr_b, v_session_a, '2026-12-20', '18:10', '19:25', 'TRAINING', 'Corrected'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE6_FAIL correct rejected: %', v_result;
  end if;
  raise notice 'PASS 6 coach corrects rejected work';

  v_result := private.c4a_submit(v_coach_b, v_record_b);
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->'record'->>'status') <> 'submitted' then
    raise exception 'CASE7_FAIL resubmit: %', v_result;
  end if;
  raise notice 'PASS 7 coach resubmits';

  -- Coach identity RPC returns only the linked coach id and name.
  -- Direct coaches SELECT stays manager-only so payroll HR columns stay hidden.
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  select count(*) into v_count from public.coaches;
  if v_count <> 0 then
    reset role;
    raise exception 'CASE_OWN_COACH_FAIL coach selected coaches rows';
  end if;
  v_result := public.get_own_coach_work_identity();
  reset role;
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->>'coach_id') <> v_hr_a::text then
    raise exception 'CASE_OWN_COACH_FAIL identity rpc %', v_result;
  end if;
  if v_result ? 'oib' or v_result ? 'iban' or v_result ? 'cijena_po_satu' then
    raise exception 'CASE_OWN_COACH_FAIL identity rpc exposed payroll fields';
  end if;
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  if public.get_coach_work_club_timezone() <> 'Europe/Zagreb' then
    reset role;
    raise exception 'CASE_TZ_FAIL unexpected club timezone';
  end if;
  begin
    perform 1 from public.club_financial_settings;
    reset role;
    raise exception 'CASE_TZ_FAIL coach read club financial settings';
  exception
    when insufficient_privilege then
      null;
  end;
  reset role;
  raise notice 'PASS coach identity rpc hides payroll HR columns';

  -- Security 1: Coach A cannot read Coach B records
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  select count(*) into v_count
  from public.coach_work_records
  where coach_id = v_hr_b;
  reset role;
  if v_count <> 0 then
    raise exception 'CASE_SEC1_FAIL coach A saw coach B records';
  end if;
  raise notice 'PASS security coach A cannot access coach B records';

  -- Security 2: Club A cannot access Club B
  v_result := private.c4a_save(
    v_coach_club_b, null, v_hr_club_b, v_session_b, '2026-12-20', '18:00', '19:30', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_SEC2_PREP_FAIL %', v_result;
  end if;
  perform private.c4a_as(v_admin);
  set local role authenticated;
  select count(*) into v_count
  from public.coach_work_records
  where club_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  reset role;
  if v_count <> 0 then
    raise exception 'CASE_SEC2_FAIL club A manager saw club B records';
  end if;
  v_result := private.c4a_save(
    v_admin, null, v_hr_club_b, v_session_b, '2026-12-20', '18:00', '19:00', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC2_FAIL club A manager wrote club B work';
  end if;
  raise notice 'PASS security club isolation';

  -- Security 3: unauthorized users cannot create
  v_result := private.c4a_save(
    v_member, null, v_hr_a, null, '2026-12-21', '10:00', '11:00', 'OTHER', 'Member work'
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC3_FAIL member created work';
  end if;
  raise notice 'PASS security unauthorized users cannot create work records';

  -- Security 5: coach cannot forge approval metadata via table update
  perform private.c4a_as(v_coach_a);
  begin
    set local role authenticated;
    update public.coach_work_records
    set status = 'approved', approved_by = v_coach_a, approved_at = now()
    where id = v_other;
    reset role;
    raise exception 'CASE_SEC5_FAIL coach updated approval fields';
  exception
    when insufficient_privilege then
      reset role;
    when others then
      reset role;
      if sqlerrm like 'CASE_SEC5_FAIL%' then
        raise;
      end if;
  end;
  raise notice 'PASS security coach cannot forge approval metadata';

  -- Security 6: unauthorized lifecycle transitions
  v_result := private.c4a_approve(v_admin, v_other);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC6_FAIL draft was approved';
  end if;
  raise notice 'PASS security unauthorized lifecycle transitions fail';

  -- Security 7: invalid coach/session combinations
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_a, v_session_b, '2026-12-20', '18:00', '19:00', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC7_FAIL coach linked another club session';
  end if;
  v_result := private.c4a_save(
    v_coach_a, null, v_hr_b, v_session_a, '2026-12-20', '18:00', '19:00', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC7_FAIL coach impersonated another coach';
  end if;
  raise notice 'PASS security invalid coach/session combinations fail';

  -- Security 8: OWNER + COACH retains both capabilities
  v_result := private.c4a_save(
    v_owner_coach, null, v_hr_owner_coach, v_session_a, '2026-12-20', '17:50', '19:35', 'TRAINING', null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_SEC8_FAIL owner-coach could not record own work: %', v_result;
  end if;
  perform private.c4a_as(v_owner_coach);
  set local role authenticated;
  select count(*) into v_count from public.coach_work_records
  where club_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  reset role;
  if v_count < 2 then
    raise exception 'CASE_SEC8_FAIL owner-coach could not view club records';
  end if;
  raise notice 'PASS security OWNER + COACH retains both capabilities';

  -- Security 10: approval separation, including dual-role submitter
  select id into v_record
  from public.coach_work_records
  where coach_id = v_hr_owner_coach
    and training_session_id = v_session_a;
  v_result := private.c4a_submit(v_owner_coach, v_record);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_SEC10_PREP_FAIL %', v_result;
  end if;
  v_result := private.c4a_approve(v_owner_coach, v_record);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC10_FAIL owner-coach approved own submission';
  end if;
  if coalesce(v_result->>'code', '') <> 'self_approval' then
    raise exception 'CASE_SEC10_FAIL expected self_approval, got %', v_result;
  end if;
  v_result := private.c4a_approve(v_admin, v_record);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_SEC10_FAIL other manager could not approve: %', v_result;
  end if;
  raise notice 'PASS security approval separation is enforced';

  -- Manager recording on behalf, then self-approval blocked
  v_result := private.c4a_save(
    v_owner, null, v_hr_a, null, '2026-12-22', '09:00', '10:00', 'OTHER', 'Manager entered duty'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_MGR_FAIL manager could not record on behalf: %', v_result;
  end if;
  v_record := (v_result->'record'->>'id')::uuid;
  v_result := private.c4a_submit(v_owner, v_record);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_MGR_FAIL manager submit: %', v_result;
  end if;
  v_result := private.c4a_approve(v_owner, v_record);
  if coalesce(v_result->>'code', '') <> 'self_approval' then
    raise exception 'CASE_MGR_FAIL manager self-approval was not blocked: %', v_result;
  end if;
  raise notice 'PASS manager-entered self-approval is blocked';

  -- Direct client writes remain revoked
  perform private.c4a_as(v_admin);
  begin
    set local role authenticated;
    insert into public.coach_work_records (
      club_id, coach_id, work_date, started_at, ended_at, duration_minutes,
      work_type, description, status, created_by, updated_by
    ) values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_hr_a, '2026-12-22',
      now(), now() + interval '1 hour', 60, 'OTHER', 'Direct insert',
      'approved', v_admin, v_admin
    );
    reset role;
    raise exception 'CASE_RLS_FAIL authenticated insert succeeded';
  exception
    when insufficient_privilege then
      reset role;
    when others then
      reset role;
      if sqlerrm like 'CASE_RLS_FAIL%' then
        raise;
      end if;
  end;
  raise notice 'PASS security RLS and grants block direct writes';

  -- Audit trail exists and is manager-readable
  perform private.c4a_as(v_admin);
  set local role authenticated;
  select count(*) into v_audit from public.coach_work_record_audit;
  reset role;
  if v_audit < 5 then
    raise exception 'CASE_AUDIT_FAIL expected audit rows, got %', v_audit;
  end if;
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  select count(*) into v_audit from public.coach_work_record_audit;
  reset role;
  if v_audit <> 0 then
    raise exception 'CASE_AUDIT_FAIL coach read audit rows';
  end if;
  raise notice 'PASS audit trail is recorded and not coach-readable';

  -- Club B admin cannot approve club A
  v_result := private.c4a_approve(v_admin_b, v_record_b);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC2_FAIL club B admin approved club A work';
  end if;
  raise notice 'PASS security club B manager cannot approve club A work';

  raise notice 'CI_COACHES_C4A_SQL_OK';
end;
$$;
