-- Isolated C5c compensation approval tests. Synthetic identities only.

create or replace function private.c5c_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

create or replace function private.c5c_snapshot(
  p_coach uuid,
  p_total bigint,
  p_records jsonb default '[]'::jsonb
)
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'engine', 'c5b-monthly-compensation-preview',
    'engineVersion', 'c5b-1',
    'roundingPolicy', 'half-away-from-zero',
    'coachId', p_coach::text,
    'reportingYear', 2026,
    'reportingMonth', 3,
    'currency', 'EUR',
    'model', 'hourly',
    'totalMinor', p_total,
    'fixedMinor', null,
    'hourlyMinor', p_total,
    'perTrainingMinor', null,
    'agreements', '[]'::jsonb,
    'approvedWorkRecordIds', p_records,
    'eligibleSessionIds', '[]'::jsonb
  );
$$;

create or replace function private.c5c_generate(
  p_actor uuid,
  p_coach uuid,
  p_total bigint,
  p_fingerprint text,
  p_records jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c5c_as(p_actor);
  set local role authenticated;
  v_result := public.generate_coach_compensation_draft(
    p_coach, 2026, 3, 'EUR', 'hourly',
    private.c5c_snapshot(p_coach, p_total, p_records),
    p_fingerprint, null, p_total, null, p_total
  );
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'message', sqlerrm);
end;
$$;

create or replace function private.c5c_approve(p_actor uuid, p_record uuid, p_fingerprint text)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c5c_as(p_actor);
  set local role authenticated;
  v_result := public.approve_coach_compensation_draft(p_record, p_fingerprint);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'message', sqlerrm);
end;
$$;

create or replace function private.c5c_reject(p_actor uuid, p_record uuid, p_reason text)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c5c_as(p_actor);
  set local role authenticated;
  v_result := public.reject_coach_compensation_draft(p_record, p_reason);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'message', sqlerrm);
end;
$$;

insert into public.coach_compensation_agreements (
  id, club_id, coach_id, compensation_model, currency,
  monthly_amount_minor, hourly_rate_minor, per_training_rate_minor,
  effective_start, effective_end, created_by, updated_by
) values
  (
    '20000000-0000-4000-8000-000000000004',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000004',
    'hourly', 'EUR', null, 2000, null,
    '2026-03-01', '2026-03-31',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001'
  ),
  (
    '20000000-0000-4000-8000-000000000006',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000006',
    'hourly', 'EUR', null, 2000, null,
    '2026-03-01', '2026-03-31',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001'
  ),
  (
    '20000000-0000-4000-8000-000000000003',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000003',
    'hourly', 'EUR', null, 2000, null,
    '2026-04-01', '2026-04-30',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001'
  )
on conflict (id) do nothing;

do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_admin uuid := '00000000-0000-4000-8000-000000000002';
  v_coach_user uuid := '00000000-0000-4000-8000-000000000003';
  v_member uuid := '00000000-0000-4000-8000-000000000005';
  v_owner_coach uuid := '00000000-0000-4000-8000-000000000006';
  v_admin_b uuid := '00000000-0000-4000-8000-000000000007';
  v_boris uuid := '10000000-0000-4000-8000-000000000004';
  v_owner_coach_row uuid := '10000000-0000-4000-8000-000000000006';
  v_club_b_coach uuid := '10000000-0000-4000-8000-000000000008';
  v_result jsonb;
  v_record uuid;
  v_replacement uuid;
  v_count integer;
  v_fp text := 'fingerprint-boris-0001';
begin
  v_result := private.c5c_generate(v_coach_user, v_boris, 2000, v_fp, '["40000000-0000-4000-8000-000000000002"]'::jsonb);
  if coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'coach-only draft generation should fail';
  end if;

  v_result := private.c5c_generate(v_member, v_boris, 2000, v_fp, '["40000000-0000-4000-8000-000000000002"]'::jsonb);
  if coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'member draft generation should fail';
  end if;

  v_result := private.c5c_generate(v_admin_b, v_boris, 2000, v_fp, '["40000000-0000-4000-8000-000000000002"]'::jsonb);
  if coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'cross-club draft generation should fail';
  end if;

  v_result := private.c5c_generate(
    v_owner, v_boris, 2000, v_fp, '["40000000-0000-4000-8000-000000000001"]'::jsonb
  );
  if coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'rejected work record must not be an eligible draft source';
  end if;

  v_result := private.c5c_generate(
    v_owner, v_boris, 9999, v_fp, '["40000000-0000-4000-8000-000000000002"]'::jsonb
  );
  if coalesce((v_result->>'ok')::boolean, false) or v_result->>'code' is distinct from 'amount_mismatch' then
    raise exception 'forged draft amount should fail: %', v_result;
  end if;

  v_result := private.c5c_generate(
    v_owner, v_boris, 2000, v_fp, '["40000000-0000-4000-8000-000000000002"]'::jsonb
  );
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'owner draft generation failed: %', v_result;
  end if;
  v_record := (v_result->>'record_id')::uuid;

  v_result := private.c5c_generate(
    v_admin, v_boris, 2000, v_fp, '["40000000-0000-4000-8000-000000000002"]'::jsonb
  );
  if v_result->>'code' is distinct from 'existing_draft' then
    raise exception 'repeated draft generation should return the existing draft: %', v_result;
  end if;

  v_result := private.c5c_approve(v_coach_user, v_record, v_fp);
  if coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'coach-only approval should fail';
  end if;

  update public.coach_work_records
  set duration_minutes = 45, updated_at = now()
  where id = '40000000-0000-4000-8000-000000000002';

  v_result := private.c5c_approve(v_admin, v_record, v_fp);
  if v_result->>'code' is distinct from 'stale' then
    raise exception 'stale draft approval should fail: %', v_result;
  end if;

  update public.coach_work_records
  set duration_minutes = 60, updated_at = now()
  where id = '40000000-0000-4000-8000-000000000002';

  -- Restoring the source does not revive the old source token. Reject and regenerate.
  v_result := private.c5c_reject(v_admin, v_record, 'stale after correction');
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'reject failed: %', v_result;
  end if;

  v_result := private.c5c_reject(v_admin, v_record, 'again');
  if coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'repeated rejection should fail';
  end if;

  v_result := private.c5c_generate(
    v_owner, v_boris, 2000, 'fingerprint-boris-0002', '["40000000-0000-4000-8000-000000000002"]'::jsonb
  );
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'replacement draft after rejection failed: %', v_result;
  end if;
  v_record := (v_result->>'record_id')::uuid;

  v_result := private.c5c_approve(v_admin, v_record, 'fingerprint-boris-0002');
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'independent approval failed: %', v_result;
  end if;

  begin
    update public.coach_compensation_records
    set total_minor = 1
    where id = v_record;
    raise exception 'approved amount update should fail';
  exception
    when others then
      if sqlerrm = 'approved amount update should fail' then
        raise;
      end if;
  end;

  update public.coach_work_records
  set duration_minutes = 45, updated_at = now()
  where id = '40000000-0000-4000-8000-000000000002';

  perform private.c5c_as(v_admin);
  set local role authenticated;
  v_result := public.request_coach_compensation_correction(
    v_record,
    'duration corrected',
    true,
    private.c5c_snapshot(v_boris, 1500, '["40000000-0000-4000-8000-000000000002"]'::jsonb),
    'fingerprint-boris-0003',
    'EUR',
    'hourly',
    null,
    1500,
    null,
    1500
  );
  reset role;
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'correction failed: %', v_result;
  end if;
  v_replacement := (v_result->>'record_id')::uuid;

  select total_minor into v_count
  from public.coach_compensation_records
  where id = v_record;
  if v_count <> 2000 then
    raise exception 'original approved amount was rewritten';
  end if;

  v_result := private.c5c_approve(v_owner, v_replacement, 'fingerprint-boris-0003');
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'replacement approval failed: %', v_result;
  end if;

  if (select status from public.coach_compensation_records where id = v_record) <> 'superseded' then
    raise exception 'original approved record was not superseded';
  end if;
  if (select total_minor from public.coach_compensation_records where id = v_record) <> 2000 then
    raise exception 'superseded snapshot amount changed';
  end if;

  v_result := private.c5c_generate(
    v_owner_coach, v_owner_coach_row, 0, 'fingerprint-self-0001', '[]'::jsonb
  );
  if not coalesce((v_result->>'ok')::boolean, false) then
    raise exception 'owner coach draft failed: %', v_result;
  end if;
  v_result := private.c5c_approve(
    v_owner_coach, (v_result->>'record_id')::uuid, 'fingerprint-self-0001'
  );
  if v_result->>'code' is distinct from 'self_approval' then
    raise exception 'owner coach self-approval should fail: %', v_result;
  end if;

  perform private.c5c_as(v_admin_b);
  set local role authenticated;
  select count(*) into v_count from public.coach_compensation_records;
  reset role;
  if v_count <> 0 then
    raise exception 'cross-club read should see no compensation records';
  end if;

  begin
    delete from public.coach_compensation_record_audit;
    raise exception 'audit delete should fail';
  exception
    when others then
      if sqlerrm = 'audit delete should fail' then
        raise;
      end if;
  end;

  if not exists (
    select 1 from public.coach_work_records
    where id = '40000000-0000-4000-8000-000000000001'
      and status = 'rejected'
      and duration_minutes = 4
  ) then
    raise exception 'rejected verification record was modified';
  end if;

  if exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname in (
        'coach_compensation_records_one_draft_idx',
        'coach_compensation_records_one_approved_idx'
      )
      and indexdef like '%currency%'
  ) then
    raise exception 'active compensation uniqueness must not be split by currency';
  end if;
end;
$$;
