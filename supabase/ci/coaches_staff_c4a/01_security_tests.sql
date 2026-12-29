-- Isolated C4a attendance work-hours tests. Synthetic identities only.

create or replace function private.c4a_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

create or replace function private.c4a_present(
  p_actor uuid,
  p_session uuid,
  p_club uuid,
  p_member bigint
)
returns void
language plpgsql
as $$
begin
  insert into public.training_session_attendance (
    session_id, member_id, club_id, status, recorded_by_profile_id
  ) values (
    p_session, p_member, p_club, 'present', p_actor
  )
  on conflict (session_id, member_id) do update
    set status = 'present',
        recorded_by_profile_id = excluded.recorded_by_profile_id,
        updated_at = now();
end;
$$;

create or replace function private.c4a_close(p_actor uuid, p_session uuid)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c4a_as(p_actor);
  set local role authenticated;
  v_result := public.close_training_session_attendance(p_session);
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
  v_hr_a uuid := '10000000-0000-4000-8000-000000000003';
  v_hr_b uuid := '10000000-0000-4000-8000-000000000004';
  v_hr_owner_coach uuid := '10000000-0000-4000-8000-000000000006';
  v_session_a uuid := '20000000-0000-4000-8000-000000000001';
  v_session_b uuid := '20000000-0000-4000-8000-000000000002';
  v_club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_result jsonb;
  v_record uuid;
  v_record_b uuid;
  v_started timestamptz;
  v_started_again timestamptz;
  v_count integer;
  v_audit integer;
  v_measured timestamptz;
begin
  -- Opening attendance without Present does not start a timer.
  select count(*) into v_count from public.coach_work_records;
  if v_count <> 0 then
    raise exception 'CASE_OPEN_FAIL timer existed before Present';
  end if;
  raise notice 'PASS attendance open without Present does not start timer';

  -- Manager Present does not attribute work to assigned coaches.
  perform private.c4a_present(v_admin, v_session_a, v_club_a, 1);
  select count(*) into v_count from public.coach_work_records;
  if v_count <> 0 then
    raise exception 'CASE_MANAGER_PRESENT_FAIL manager Present created coach work';
  end if;
  raise notice 'PASS manager Present does not invent coach work';

  -- First coach Present starts that coach timer only.
  perform private.c4a_present(v_coach_a, v_session_a, v_club_a, 2);
  select id, started_at into v_record, v_started
  from public.coach_work_records
  where coach_id = v_hr_a and training_session_id = v_session_a;
  if v_record is null or v_started is null then
    raise exception 'CASE_START_FAIL first Present did not start timer';
  end if;
  raise notice 'PASS first successful Present starts the timer';

  -- Later Present and Present-to-Absent do not reset or erase started_at.
  perform private.c4a_present(v_coach_a, v_session_a, v_club_a, 3);
  update public.training_session_attendance
  set status = 'absent', recorded_by_profile_id = v_coach_a
  where session_id = v_session_a and member_id = 2;
  select started_at into v_started_again
  from public.coach_work_records where id = v_record;
  if v_started_again is distinct from v_started then
    raise exception 'CASE_START_FAIL started_at changed';
  end if;
  select count(*) into v_count
  from public.coach_work_records
  where coach_id = v_hr_a and training_session_id = v_session_a;
  if v_count <> 1 then
    raise exception 'CASE_START_FAIL duplicate timer';
  end if;
  raise notice 'PASS later Present and Absent keep the original start';

  -- Second coach Present creates a separate timer.
  perform private.c4a_present(v_coach_b, v_session_a, v_club_a, 4);
  select count(*) into v_count
  from public.coach_work_records
  where training_session_id = v_session_a;
  if v_count <> 2 then
    raise exception 'CASE_MULTI_FAIL expected separate coach timers, got %', v_count;
  end if;
  raise notice 'PASS two coaches keep separate timers';

  -- Unlinked or unauthorized actors do not start timers.
  perform private.c4a_present(v_member, v_session_a, v_club_a, 5);
  select count(*) into v_count from public.coach_work_records;
  if v_count <> 2 then
    raise exception 'CASE_MEMBER_FAIL member Present created work';
  end if;
  raise notice 'PASS unauthorized Present does not create work';

  -- Close with no Present for that coach does not fabricate a record.
  v_result := private.c4a_close(v_owner_coach, v_session_a);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_CLOSE_EMPTY_FAIL %', v_result;
  end if;
  select count(*) into v_count
  from public.coach_work_records
  where coach_id = v_hr_owner_coach;
  if v_count <> 0 then
    raise exception 'CASE_CLOSE_EMPTY_FAIL fabricated work without Present';
  end if;
  raise notice 'PASS close without Present does not fabricate work';

  -- Reopen so the assigned coaches can close their own timers.
  perform private.c4a_as(v_admin);
  set local role authenticated;
  v_result := public.reopen_training_session_attendance(v_session_a);
  reset role;
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_REOPEN_FAIL %', v_result;
  end if;

  update public.coach_work_records
  set started_at = now() - interval '90 minutes',
      measured_started_at = now() - interval '90 minutes'
  where training_session_id = v_session_a;

  v_result := private.c4a_close(v_coach_a, v_session_a);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_CLOSE_FAIL %', v_result;
  end if;
  if (select status from public.coach_work_records where id = v_record) <> 'submitted'
     or (select duration_minutes from public.coach_work_records where id = v_record) < 89 then
    raise exception 'CASE_CLOSE_FAIL coach close did not submit measured work';
  end if;
  raise notice 'PASS Close Training submits the coach work record';

  -- Repeated close is idempotent and does not duplicate.
  v_result := private.c4a_close(v_coach_a, v_session_a);
  select count(*) into v_count
  from public.coach_work_records
  where coach_id = v_hr_a and training_session_id = v_session_a;
  if v_count <> 1 then
    raise exception 'CASE_DUP_FAIL repeated close duplicated work';
  end if;
  raise notice 'PASS repeated Close Training stays idempotent';

  -- Coach B did not close, so manager/coach A close must not end coach B.
  if (select ended_at from public.coach_work_records where coach_id = v_hr_b and training_session_id = v_session_a) is not null then
    raise exception 'CASE_MULTI_FAIL coach B received an invented end timestamp';
  end if;
  v_result := private.c4a_close(v_coach_b, v_session_a);
  if (select status from public.coach_work_records where coach_id = v_hr_b and training_session_id = v_session_a) <> 'submitted' then
    raise exception 'CASE_MULTI_FAIL coach B close did not submit own work: %', v_result;
  end if;
  select id into v_record_b
  from public.coach_work_records
  where coach_id = v_hr_b and training_session_id = v_session_a;
  raise notice 'PASS each coach close finalizes only that coach';

  -- Closed attendance rejects further marks.
  begin
    perform private.c4a_present(v_coach_a, v_session_a, v_club_a, 6);
    raise exception 'CASE_CLOSED_EDIT_FAIL attendance changed after close';
  exception
    when others then
      if sqlerrm like 'CASE_CLOSED_EDIT_FAIL%' then
        raise;
      end if;
  end;
  raise notice 'PASS attendance edits after closure are rejected';

  -- Coach cannot read administrative work records.
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  select count(*) into v_count from public.coach_work_records;
  reset role;
  if v_count <> 0 then
    raise exception 'CASE_SEC_FAIL coach read work records';
  end if;
  raise notice 'PASS coach cannot view administrative work-hour data';

  -- Coach cannot approve or change timestamps.
  v_result := private.c4a_approve(v_coach_a, v_record);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC_FAIL coach approved work';
  end if;
  perform private.c4a_as(v_coach_a);
  begin
    set local role authenticated;
    update public.coach_work_records
    set started_at = now(), ended_at = now() + interval '1 hour'
    where id = v_record;
    reset role;
    raise exception 'CASE_SEC_FAIL coach changed timestamps';
  exception
    when insufficient_privilege then
      reset role;
    when others then
      reset role;
      if sqlerrm like 'CASE_SEC_FAIL%' then
        raise;
      end if;
  end;
  raise notice 'PASS coach cannot approve or change timestamps';

  -- Approval separation.
  v_result := private.c4a_approve(v_coach_a, v_record);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_SEC_FAIL coach approve succeeded';
  end if;
  v_result := private.c4a_approve(v_admin, v_record);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_APPROVE_FAIL %', v_result;
  end if;
  raise notice 'PASS manager approves work';

  -- Approved record stays protected from ordinary overwrite.
  v_result := private.c4a_close(v_coach_a, v_session_a);
  if (select status from public.coach_work_records where id = v_record) <> 'approved' then
    raise exception 'CASE_APPROVED_FAIL close overwrote approved work';
  end if;
  raise notice 'PASS approved records remain protected';

  -- Reject requires a reason, correction preserves measured timestamps.
  v_result := private.c4a_reject(v_admin, v_record_b, 'no');
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_REJECT_FAIL short reason accepted';
  end if;
  v_result := private.c4a_reject(v_admin, v_record_b, 'End time is incorrect');
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_REJECT_FAIL %', v_result;
  end if;
  select measured_started_at into v_measured
  from public.coach_work_records where id = v_record_b;
  perform private.c4a_as(v_admin);
  set local role authenticated;
  v_result := public.correct_approved_coach_work_record(
    v_record_b, '2026-12-20', '18:00', '19:30', null, 'Corrected closing time'
  );
  reset role;
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->'record'->>'status') <> 'submitted' then
    raise exception 'CASE_CORRECT_FAIL %', v_result;
  end if;
  if (select measured_started_at from public.coach_work_records where id = v_record_b) is distinct from v_measured then
    raise exception 'CASE_CORRECT_FAIL measured start was replaced';
  end if;
  raise notice 'PASS correction requires a reason and preserves measured timestamps';

  -- OWNER + COACH can start and close own work, and can review club records.
  perform private.c4a_as(v_admin);
  set local role authenticated;
  perform public.reopen_training_session_attendance(v_session_a);
  reset role;
  perform private.c4a_present(v_owner_coach, v_session_a, v_club_a, 7);
  update public.coach_work_records
  set started_at = now() - interval '45 minutes',
      measured_started_at = now() - interval '45 minutes'
  where coach_id = v_hr_owner_coach;
  v_result := private.c4a_close(v_owner_coach, v_session_a);
  select id into v_record
  from public.coach_work_records
  where coach_id = v_hr_owner_coach;
  if v_record is null then
    raise exception 'CASE_OWNER_COACH_FAIL owner coach timer missing: %', v_result;
  end if;
  v_result := private.c4a_approve(v_owner_coach, v_record);
  if coalesce(v_result->>'code', '') <> 'self_approval' then
    raise exception 'CASE_OWNER_COACH_FAIL self approval was not blocked: %', v_result;
  end if;
  perform private.c4a_as(v_owner_coach);
  set local role authenticated;
  select count(*) into v_count from public.coach_work_records
  where club_id = v_club_a;
  reset role;
  if v_count < 1 then
    raise exception 'CASE_OWNER_COACH_FAIL owner coach could not review club work';
  end if;
  raise notice 'PASS OWNER + COACH retains both capabilities';

  -- Cross-club close and read are denied.
  perform private.c4a_as(v_admin);
  set local role authenticated;
  select count(*) into v_count
  from public.coach_work_records
  where club_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  reset role;
  if v_count <> 0 then
    raise exception 'CASE_CLUB_FAIL club A saw club B work';
  end if;
  v_result := private.c4a_close(v_admin, v_session_b);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_CLUB_FAIL club A closed club B session';
  end if;
  v_result := private.c4a_approve(v_admin_b, v_record_b);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_CLUB_FAIL club B approved club A work';
  end if;
  raise notice 'PASS cross-club access is denied';

  -- Unauthorized close.
  v_result := private.c4a_close(v_member, v_session_a);
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_CLOSE_AUTH_FAIL member closed training';
  end if;
  raise notice 'PASS unauthorized Close Training is denied';

  -- Coach cannot execute manual draft writes.
  perform private.c4a_as(v_coach_a);
  begin
    set local role authenticated;
    perform public.save_coach_work_draft(
      null, v_hr_a, v_session_a, '2026-12-20', '18:00', '19:00', 'TRAINING', null
    );
    reset role;
    raise exception 'CASE_MANUAL_FAIL coach saved a manual work draft';
  exception
    when insufficient_privilege then
      reset role;
    when others then
      reset role;
      if sqlerrm like 'CASE_MANUAL_FAIL%' then
        raise;
      end if;
  end;
  raise notice 'PASS coach cannot create manual work records';

  -- Audit keeps original measurements and is manager-only.
  perform private.c4a_as(v_admin);
  set local role authenticated;
  select count(*) into v_audit
  from public.coach_work_record_audit
  where work_record_id = v_record_b
    and action = 'corrected'
    and before_values ? 'measured_started_at';
  reset role;
  if v_audit < 1 then
    raise exception 'CASE_AUDIT_FAIL correction audit missing measured values';
  end if;
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  select count(*) into v_audit from public.coach_work_record_audit;
  reset role;
  if v_audit <> 0 then
    raise exception 'CASE_AUDIT_FAIL coach read audit rows';
  end if;
  raise notice 'PASS audit history preserves original values';

  -- Identity RPC still hides payroll columns, timezone RPC still works.
  perform private.c4a_as(v_coach_a);
  set local role authenticated;
  select count(*) into v_count from public.coaches;
  if v_count <> 0 then
    reset role;
    raise exception 'CASE_OWN_COACH_FAIL coach selected coaches rows';
  end if;
  v_result := public.get_own_coach_work_identity();
  if public.get_coach_work_club_timezone() <> 'Europe/Zagreb' then
    reset role;
    raise exception 'CASE_TZ_FAIL unexpected club timezone';
  end if;
  reset role;
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or v_result ? 'oib'
     or v_result ? 'iban' then
    raise exception 'CASE_OWN_COACH_FAIL identity rpc %', v_result;
  end if;
  raise notice 'PASS coach identity rpc hides payroll HR columns';

  -- Same-minute close must not lock attendance or submit a zero-duration draft.
  insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status)
  values (
    '20000000-0000-4000-8000-000000000003',
    v_club_a,
    '2026-12-21',
    '18:00',
    '19:30',
    'scheduled'
  );
  insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at)
  values (
    '30000000-0000-4000-8000-000000000013',
    v_club_a,
    '20000000-0000-4000-8000-000000000003',
    v_coach_a,
    null
  );
  perform private.c4a_present(
    v_coach_a,
    '20000000-0000-4000-8000-000000000003',
    v_club_a,
    1
  );
  v_result := private.c4a_close(v_coach_a, '20000000-0000-4000-8000-000000000003');
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'CASE_TOO_SOON_FAIL same-minute close succeeded: %', v_result;
  end if;
  if (select attendance_closed_at from public.training_sessions where id = '20000000-0000-4000-8000-000000000003') is not null then
    raise exception 'CASE_TOO_SOON_FAIL attendance closed before duration was valid';
  end if;
  if (select status from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000003') <> 'draft' then
    raise exception 'CASE_TOO_SOON_FAIL timer left a non-draft state';
  end if;
  update public.coach_work_records
  set started_at = now() - interval '5 minutes',
      measured_started_at = now() - interval '5 minutes'
  where training_session_id = '20000000-0000-4000-8000-000000000003';
  v_result := private.c4a_close(v_coach_a, '20000000-0000-4000-8000-000000000003');
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (select status from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000003') <> 'submitted' then
    raise exception 'CASE_TOO_SOON_FAIL retry close did not submit: %', v_result;
  end if;
  raise notice 'PASS same-minute close stays retryable and does not lock attendance';

  -- Over-limit timers close attendance, stay draft, and can be corrected by a manager.
  insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status)
  values (
    '20000000-0000-4000-8000-000000000004',
    v_club_a,
    '2026-12-22',
    '18:00',
    '19:30',
    'scheduled'
  );
  insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at)
  values (
    '30000000-0000-4000-8000-000000000014',
    v_club_a,
    '20000000-0000-4000-8000-000000000004',
    v_coach_a,
    null
  );
  perform private.c4a_present(
    v_coach_a,
    '20000000-0000-4000-8000-000000000004',
    v_club_a,
    1
  );
  update public.coach_work_records
  set started_at = now() - interval '25 hours',
      measured_started_at = now() - interval '25 hours'
  where training_session_id = '20000000-0000-4000-8000-000000000004';
  v_result := private.c4a_close(v_coach_a, '20000000-0000-4000-8000-000000000004');
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (select attendance_closed_at from public.training_sessions where id = '20000000-0000-4000-8000-000000000004') is null
     or (select status from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000004') <> 'draft' then
    raise exception 'CASE_OVERLIMIT_FAIL %', v_result;
  end if;
  select id, measured_started_at into v_record, v_measured
  from public.coach_work_records
  where training_session_id = '20000000-0000-4000-8000-000000000004';
  perform private.c4a_as(v_admin);
  set local role authenticated;
  v_result := public.correct_approved_coach_work_record(
    v_record, '2026-12-22', '18:00', '19:30', null, 'Corrected over-limit timer'
  );
  reset role;
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (v_result->'record'->>'status') <> 'submitted' then
    raise exception 'CASE_OVERLIMIT_FAIL draft correction failed: %', v_result;
  end if;
  if (select measured_started_at from public.coach_work_records where id = v_record) is distinct from v_measured then
    raise exception 'CASE_OVERLIMIT_FAIL measured start was replaced';
  end if;
  raise notice 'PASS over-limit draft can be corrected without replacing measured start';

  -- Draft correction must not finalize a timer while attendance is still open.
  insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status)
  values (
    '20000000-0000-4000-8000-000000000005',
    v_club_a,
    '2026-12-23',
    '18:00',
    '19:30',
    'scheduled'
  );
  insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at)
  values
    (
      '30000000-0000-4000-8000-000000000015',
      v_club_a,
      '20000000-0000-4000-8000-000000000005',
      v_coach_a,
      null
    ),
    (
      '30000000-0000-4000-8000-000000000016',
      v_club_a,
      '20000000-0000-4000-8000-000000000005',
      v_coach_b,
      null
    );
  perform private.c4a_present(
    v_coach_a,
    '20000000-0000-4000-8000-000000000005',
    v_club_a,
    1
  );
  select id into v_record
  from public.coach_work_records
  where training_session_id = '20000000-0000-4000-8000-000000000005'
    and coach_id = v_hr_a;
  perform private.c4a_as(v_admin);
  set local role authenticated;
  v_result := public.correct_approved_coach_work_record(
    v_record, '2026-12-23', '18:00', '19:30', null, 'Should not finalize open timer'
  );
  reset role;
  if coalesce(v_result->>'ok', 'false') = 'true'
     or (select status from public.coach_work_records where id = v_record) <> 'draft'
     or (select ended_at from public.coach_work_records where id = v_record) is not null then
    raise exception 'CASE_OPEN_DRAFT_FAIL correction finalized an open timer: %', v_result;
  end if;
  raise notice 'PASS draft correction cannot finalize a timer while attendance is open';

  -- If another coach already closed attendance, a same-minute close stays retryable.
  perform private.c4a_present(
    v_coach_b,
    '20000000-0000-4000-8000-000000000005',
    v_club_a,
    2
  );
  update public.coach_work_records
  set started_at = now() - interval '5 minutes',
      measured_started_at = now() - interval '5 minutes'
  where training_session_id = '20000000-0000-4000-8000-000000000005'
    and coach_id = v_hr_a;
  v_result := private.c4a_close(v_coach_a, '20000000-0000-4000-8000-000000000005');
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'CASE_LATE_TOO_SOON_FAIL first coach close failed: %', v_result;
  end if;
  v_result := private.c4a_close(v_coach_b, '20000000-0000-4000-8000-000000000005');
  if coalesce(v_result->>'ok', 'false') = 'true'
     or (select status from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000005' and coach_id = v_hr_b) <> 'draft'
     or (select attendance_closed_at from public.training_sessions where id = '20000000-0000-4000-8000-000000000005') is null then
    raise exception 'CASE_LATE_TOO_SOON_FAIL late same-minute close reported success: %', v_result;
  end if;
  update public.coach_work_records
  set started_at = now() - interval '5 minutes',
      measured_started_at = now() - interval '5 minutes'
  where training_session_id = '20000000-0000-4000-8000-000000000005'
    and coach_id = v_hr_b;
  v_result := private.c4a_close(v_coach_b, '20000000-0000-4000-8000-000000000005');
  if coalesce(v_result->>'ok', 'false') <> 'true'
     or (select status from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000005' and coach_id = v_hr_b) <> 'submitted' then
    raise exception 'CASE_LATE_TOO_SOON_FAIL retry after closed attendance did not submit: %', v_result;
  end if;
  raise notice 'PASS late same-minute close stays retryable after attendance is closed';

  raise notice 'CI_COACHES_C4A_SQL_OK';
end;
$$;
