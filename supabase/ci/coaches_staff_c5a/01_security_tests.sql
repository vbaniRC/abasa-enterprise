-- Isolated C5a compensation tests. Synthetic identities only.

create or replace function private.c5a_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

create or replace function private.c5a_create(
  p_actor uuid,
  p_coach uuid,
  p_model text,
  p_currency text,
  p_monthly bigint,
  p_hourly bigint,
  p_training bigint,
  p_start date,
  p_end date,
  p_note text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c5a_as(p_actor);
  set local role authenticated;
  v_result := public.create_coach_compensation_agreement(
    p_coach, p_model, p_currency, p_monthly, p_hourly, p_training, p_start, p_end, p_note
  );
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'message', sqlerrm);
end;
$$;

create or replace function private.c5a_end(p_actor uuid, p_agreement uuid, p_end date)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c5a_as(p_actor);
  set local role authenticated;
  v_result := public.end_coach_compensation_agreement(p_agreement, p_end);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'message', sqlerrm);
end;
$$;

create or replace function private.c5a_void(p_actor uuid, p_agreement uuid)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c5a_as(p_actor);
  set local role authenticated;
  v_result := public.void_scheduled_coach_compensation_agreement(p_agreement);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'message', sqlerrm);
end;
$$;

create or replace function private.c5a_count(p_actor uuid)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  perform private.c5a_as(p_actor);
  set local role authenticated;
  select count(*) into v_count from public.coach_compensation_agreements;
  reset role;
  return v_count;
exception
  when others then
    reset role;
    return -1;
end;
$$;

do $$
declare
  v_today date := private.coach_compensation_club_today('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_admin uuid := '00000000-0000-4000-8000-000000000002';
  v_coach uuid := '00000000-0000-4000-8000-000000000003';
  v_member uuid := '00000000-0000-4000-8000-000000000005';
  v_owner_coach uuid := '00000000-0000-4000-8000-000000000006';
  v_admin_b uuid := '00000000-0000-4000-8000-000000000007';
  v_ana uuid := '10000000-0000-4000-8000-000000000003';
  v_boris uuid := '10000000-0000-4000-8000-000000000004';
  v_owner_coach_row uuid := '10000000-0000-4000-8000-000000000006';
  v_club_b_coach uuid := '10000000-0000-4000-8000-000000000008';
  v_result jsonb;
  v_id uuid;
  v_later uuid;
  v_prev uuid;
  v_count integer;
  v_rate numeric;
  v_status text;
  v_minutes integer;
begin
  -- Fixed monthly
  v_result := private.c5a_create(
    v_owner, v_ana, 'fixed_monthly', 'EUR', 50000, null, null, v_today - 10, null, 'monthly'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'OWNER fixed monthly create failed: %', v_result;
  end if;
  v_prev := (v_result->>'agreement_id')::uuid;

  -- Hourly by administrator
  v_result := private.c5a_create(
    v_admin, v_boris, 'hourly', 'EUR', null, 2000, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'ADMIN hourly create failed: %', v_result;
  end if;

  -- Per training and combined by OWNER+COACH
  v_result := private.c5a_create(
    v_owner_coach, v_owner_coach_row, 'per_training', 'EUR', null, null, 3000, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'OWNER+COACH per-training create failed: %', v_result;
  end if;

  -- Combined two components on Boris would overlap hourly. Use a new period after ending? 
  -- Create combined on a coach that has no agreement: none left except we can end Boris later.
  -- Use Club B coach via admin B for combined three, and schedule combined two on Ana after versioning.

  -- Coach-only, member, and cross-club writes are denied
  v_result := private.c5a_create(
    v_coach, v_ana, 'hourly', 'EUR', null, 1500, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'COACH-only write was allowed';
  end if;

  v_result := private.c5a_create(
    v_member, v_ana, 'hourly', 'EUR', null, 1500, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'MEMBER write was allowed';
  end if;

  v_result := private.c5a_create(
    v_admin_b, v_ana, 'hourly', 'EUR', null, 1500, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Cross-club write was allowed';
  end if;

  v_result := private.c5a_create(
    v_owner, v_club_b_coach, 'hourly', 'EUR', null, 1500, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Cross-club coach write was allowed';
  end if;

  -- Invalid amounts, currency, dates, combined rules
  v_result := private.c5a_create(
    v_owner, v_boris, 'hourly', 'EUR', null, 0, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Zero hourly rate was allowed';
  end if;

  v_result := private.c5a_create(
    v_owner, v_boris, 'hourly', 'EUR', null, 9007199254740992, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Unsafe hourly rate was allowed';
  end if;

  v_result := private.c5a_create(
    v_owner, v_boris, 'hourly', 'EU', null, 2000, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Invalid currency was allowed';
  end if;

  v_result := private.c5a_create(
    v_owner, v_boris, 'hourly', 'EUR', null, 2000, null, v_today, v_today - 1, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Invalid date range was allowed';
  end if;

  v_result := private.c5a_create(
    v_owner, v_boris, 'combined', 'EUR', 10000, null, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Combined with one component was allowed';
  end if;

  v_result := private.c5a_create(
    v_owner, v_boris, 'combined', 'EUR', 10000, 0, null, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Combined zero component was allowed';
  end if;

  -- Same-day replacement is rejected and history stays
  v_result := private.c5a_create(
    v_owner, v_ana, 'hourly', 'EUR', null, 2500, null, v_today - 10, null, null
  );
  if coalesce(v_result->>'ok', 'false') = 'true' then
    raise exception 'Same-day overlapping replacement was allowed';
  end if;

  -- Rate change creates a new version and closes the previous open agreement
  v_result := private.c5a_create(
    v_owner, v_ana, 'combined', 'EUR', 30000, 1000, null, v_today, null, 'raise'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Rate change failed: %', v_result;
  end if;
  v_id := (v_result->>'agreement_id')::uuid;

  if not exists (
    select 1
    from public.coach_compensation_agreements
    where id = v_prev
      and effective_end = v_today - 1
  ) then
    raise exception 'Previous agreement was not closed on the day before the new start';
  end if;

  select count(*) into v_count
  from public.coach_compensation_agreements
  where coach_id = v_ana and voided_at is null;
  if v_count <> 2 then
    raise exception 'Historical agreement was not preserved';
  end if;

  -- Future agreement
  v_result := private.c5a_create(
    v_owner, v_ana, 'combined', 'EUR', 25000, 1000, 1500, v_today + 15, null, 'future'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Scheduled agreement failed: %', v_result;
  end if;
  v_id := (v_result->>'agreement_id')::uuid;

  -- Current agreement remains applicable today
  select count(*) into v_count
  from public.coach_compensation_agreements
  where coach_id = v_ana
    and voided_at is null
    and effective_start <= v_today
    and (effective_end is null or effective_end >= v_today);
  if v_count <> 1 then
    raise exception 'Current agreement selection is not unique';
  end if;

  -- Void scheduled and restore the agreement it superseded
  v_result := private.c5a_void(v_owner, v_id);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Void scheduled failed: %', v_result;
  end if;

  select count(*) into v_count
  from public.coach_compensation_agreements
  where coach_id = v_ana
    and voided_at is null
    and effective_start <= v_today
    and effective_end is null;
  if v_count <> 1 then
    raise exception 'Voiding the scheduled agreement did not restore current coverage';
  end if;

  -- Combined three components after void
  v_result := private.c5a_create(
    v_owner, v_ana, 'combined', 'EUR', 25000, 1000, 1500, v_today + 20, null, 'three'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Combined three-component schedule failed: %', v_result;
  end if;
  v_id := (v_result->>'agreement_id')::uuid;

  v_result := private.c5a_create(
    v_owner, v_ana, 'hourly', 'EUR', null, 1800, null, v_today + 40, null, 'later'
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Later scheduled agreement failed: %', v_result;
  end if;
  v_later := (v_result->>'agreement_id')::uuid;

  v_result := private.c5a_void(v_owner, v_id);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Voiding the earlier scheduled agreement failed: %', v_result;
  end if;

  if not exists (
    select 1
    from public.coach_compensation_agreements
    where coach_id = v_ana
      and voided_at is null
      and effective_start <= v_today
      and effective_end = (v_today + 39)
  ) then
    raise exception 'Voiding the earlier scheduled agreement did not bridge coverage to the later agreement';
  end if;

  v_result := private.c5a_void(v_owner, v_later);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Voiding the later scheduled agreement failed: %', v_result;
  end if;

  if not exists (
    select 1
    from public.coach_compensation_agreements
    where coach_id = v_ana
      and voided_at is null
      and effective_start <= v_today
      and effective_end is null
  ) then
    raise exception 'Voiding the later scheduled agreement did not restore open coverage';
  end if;

  -- End current agreement
  select id into v_id
  from public.coach_compensation_agreements
  where coach_id = v_boris and voided_at is null and effective_end is null;
  v_result := private.c5a_end(v_admin, v_id, v_today);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'End agreement failed: %', v_result;
  end if;

  -- Combined two components on Boris after end, starting tomorrow
  v_result := private.c5a_create(
    v_admin, v_boris, 'combined', 'EUR', 20000, null, 2000, v_today + 1, null, null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Combined two-component create failed: %', v_result;
  end if;

  -- Club B combined three
  v_result := private.c5a_create(
    v_admin_b, v_club_b_coach, 'combined', 'USD', 25000, 1000, 1500, v_today, null, null
  );
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    raise exception 'Club B combined create failed: %', v_result;
  end if;

  -- Reads
  if private.c5a_count(v_owner) < 1 then
    raise exception 'OWNER cannot read agreements';
  end if;
  if private.c5a_count(v_admin) < 1 then
    raise exception 'ADMIN cannot read agreements';
  end if;
  if private.c5a_count(v_owner_coach) < 1 then
    raise exception 'OWNER+COACH cannot read agreements';
  end if;
  if private.c5a_count(v_coach) <> 0 then
    raise exception 'COACH-only read was allowed';
  end if;
  if private.c5a_count(v_member) <> 0 then
    raise exception 'MEMBER read was allowed';
  end if;

  perform private.c5a_as(v_admin_b);
  set local role authenticated;
  select count(*) into v_count
  from public.coach_compensation_agreements
  where club_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  reset role;
  if v_count <> 0 then
    raise exception 'Cross-club read was allowed';
  end if;

  -- Direct writes denied
  begin
    perform private.c5a_as(v_owner);
    set local role authenticated;
    insert into public.coach_compensation_agreements (
      club_id, coach_id, compensation_model, currency, monthly_amount_minor,
      effective_start, created_by, updated_by
    ) values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_ana, 'fixed_monthly', 'EUR', 100,
      v_today, v_owner, v_owner
    );
    reset role;
    raise exception 'Direct insert was allowed';
  exception
    when insufficient_privilege then
      reset role;
    when others then
      reset role;
      if sqlerrm = 'Direct insert was allowed' then
        raise;
      end if;
  end;

  -- Coach without agreement remains a valid coach
  if not exists (
    select 1 from public.coaches where id = '10000000-0000-4000-8000-000000000009'
  ) then
    raise exception 'Coach without agreement disappeared';
  end if;
  if exists (
    select 1
    from public.coach_compensation_agreements
    where coach_id = '10000000-0000-4000-8000-000000000009'
  ) then
    raise exception 'Agreement was created automatically';
  end if;

  -- Legacy rate and rejected work record unchanged
  select cijena_po_satu into v_rate from public.coaches where id = v_ana;
  if v_rate is distinct from 12.5 then
    raise exception 'Legacy cijena_po_satu changed';
  end if;

  select status, duration_minutes into v_status, v_minutes
  from public.coach_work_records
  where id = '40000000-0000-4000-8000-000000000001';
  if v_status <> 'rejected' or v_minutes <> 4 then
    raise exception 'Rejected work record changed';
  end if;

  -- Audit exists and is not writable
  select count(*) into v_count from public.coach_compensation_audit;
  if v_count < 1 then
    raise exception 'Audit rows were not written';
  end if;

  begin
    perform private.c5a_as(v_owner);
    set local role authenticated;
    update public.coach_compensation_audit set action = 'created';
    reset role;
    raise exception 'Audit update was allowed';
  exception
    when insufficient_privilege then
      reset role;
    when others then
      reset role;
      if sqlerrm = 'Audit update was allowed' then
        raise;
      end if;
  end;
end;
$$;
