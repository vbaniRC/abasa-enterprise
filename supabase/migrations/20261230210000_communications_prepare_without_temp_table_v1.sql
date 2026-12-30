-- ABASA Communications E4D: Prepare campaign without a session temporary table.
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Why this exists:
--   Production Prepare fails with SQLSTATE 21000 at the
--   session temporary-table delete.
--   Normal Prepare does not reproduce that error locally.
--   Removing DELETE while keeping IF NOT EXISTS temp-table reuse is unsafe.
--   This replacement keeps the same recipient selection, classification,
--   deduplication, suppression, club checks, and campaign idempotency, and
--   builds candidates from a query instead of a session temporary table.
--
-- This migration does not send email, queue delivery, or change sending gates.

begin;

create or replace function public.prepare_communication_campaign(
  p_draft_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_uid uuid;
  v_draft public.communication_drafts%rowtype;
  v_selection jsonb;
  v_member_ids bigint[];
  v_parent_ids bigint[];
  v_coach_ids uuid[];
  v_group_ids uuid[];
  v_program_ids uuid[];
  v_include_guardians boolean;
  v_campaign_id uuid;
  v_key text;
  v_skip text;
  v_email text;
  v_existing uuid;
  rec record;
  v_related bigint[];
  v_sqlstate text;
  v_context text;
  v_table text;
  v_constraint text;
  v_frames jsonb;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  select *
    into v_draft
  from public.communication_drafts as d
  where d.id = p_draft_id
  for update;

  if v_draft.id is null or v_draft.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if length(btrim(coalesce(v_draft.subject, ''))) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_subject');
  end if;

  v_selection := coalesce(v_draft.recipient_selection, '{}'::jsonb);
  if not private.communication_selection_is_safe(v_selection) then
    return jsonb_build_object('ok', false, 'code', 'invalid_selection');
  end if;

  v_member_ids := private.communication_selection_ids_bigint(v_selection, 'memberIds');
  v_parent_ids := private.communication_selection_ids_bigint(v_selection, 'parentIds');
  v_coach_ids := private.communication_selection_ids_uuid(v_selection, 'coachIds');
  v_group_ids := private.communication_selection_ids_uuid(v_selection, 'groupIds');
  v_program_ids := private.communication_selection_ids_uuid(v_selection, 'programIds');
  v_include_guardians := coalesce((v_selection ->> 'includeLinkedGuardians')::boolean, true);

  if exists (
    select 1 from unnest(v_member_ids) as selected(id)
    left join public.members as m on m.id = selected.id
    where m.id is null or m.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_parent_ids) as selected(id)
    left join public.parents as p on p.id = selected.id
    where p.id is null or p.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_coach_ids) as selected(id)
    left join public.coaches as c on c.id = selected.id
    where c.id is null or c.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_group_ids) as selected(id)
    left join public.groups as g on g.id = selected.id
    where g.id is null or g.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_program_ids) as selected(id)
    left join public.programs as p on p.id = selected.id
    where p.id is null or p.club_id is distinct from v_club
  ) then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  v_key := 'e3-draft-' || v_draft.id::text;

  select c.id
    into v_campaign_id
  from public.communication_campaigns as c
  where c.club_id = v_club
    and c.idempotency_key = v_key
  for update;

  if v_campaign_id is not null then
    if exists (
      select 1
      from public.communication_campaigns as c
      where c.id = v_campaign_id
        and c.status is distinct from 'draft'
    ) or private.communication_campaign_is_locked(v_campaign_id) then
      return jsonb_build_object('ok', false, 'code', 'recipients_locked');
    end if;

    delete from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.club_id = v_club;

    update public.communication_campaigns as c
       set category = v_draft.category,
           reply_mode = v_draft.reply_mode,
           draft_id = v_draft.id,
           initiated_by = v_uid
     where c.id = v_campaign_id;
  else
    insert into public.communication_campaigns (
      club_id, draft_id, category, status, reply_mode, initiated_by, idempotency_key
    ) values (
      v_club, v_draft.id, v_draft.category, 'draft', v_draft.reply_mode, v_uid, v_key
    )
    returning id into v_campaign_id;
  end if;

  for rec in
    with prepare_candidate_rows as (
      select
        member_candidates.source_kind,
        member_candidates.display_name,
        member_candidates.email_original,
        member_candidates.member_id,
        null::bigint as parent_id,
        null::uuid as coach_id,
        null::uuid as group_id,
        null::uuid as program_id,
        member_candidates.related_member_ids
      from (
        select
          'member'::text as source_kind,
          btrim(m.first_name || ' ' || m.last_name) as display_name,
          m.email as email_original,
          m.id as member_id,
          array[m.id] as related_member_ids
        from public.members as m
        where m.club_id = v_club
          and m.id = any (v_member_ids)
      ) as member_candidates

      union all

      select
        group_candidates.source_kind,
        group_candidates.display_name,
        group_candidates.email_original,
        group_candidates.member_id,
        null::bigint as parent_id,
        null::uuid as coach_id,
        group_candidates.group_id,
        group_candidates.program_id,
        group_candidates.related_member_ids
      from (
        select distinct on (m.id)
          case when g.id = any (v_group_ids) then 'group' else 'program' end as source_kind,
          btrim(m.first_name || ' ' || m.last_name) as display_name,
          m.email as email_original,
          m.id as member_id,
          g.id as group_id,
          g.program_id as program_id,
          array[m.id] as related_member_ids
        from public.members as m
        join public.members_groups as mg on mg.member_id = m.id
        join public.groups as g on g.id = mg.group_id
        where m.club_id = v_club
          and g.club_id = v_club
          and coalesce(m.active, true)
          and (
            g.id = any (v_group_ids)
            or g.program_id = any (v_program_ids)
          )
          and not (m.id = any (v_member_ids))
        order by m.id, g.id
      ) as group_candidates

      union all

      select
        parent_candidates.source_kind,
        parent_candidates.display_name,
        parent_candidates.email_original,
        parent_candidates.member_id,
        parent_candidates.parent_id,
        null::uuid as coach_id,
        null::uuid as group_id,
        null::uuid as program_id,
        parent_candidates.related_member_ids
      from (
        select
          'parent'::text as source_kind,
          btrim(p.first_name || ' ' || p.last_name) as display_name,
          p.email as email_original,
          case
            when count(distinct m.id) filter (
              where m.id is not null
                and (
                  p.id = any (v_parent_ids)
                  or m.id = any (v_member_ids)
                  or exists (
                    select 1
                    from public.members_groups as audience_mg
                    join public.groups as audience_g on audience_g.id = audience_mg.group_id
                    where audience_mg.member_id = m.id
                      and audience_g.club_id = v_club
                      and coalesce(m.active, true)
                      and (
                        audience_g.id = any (v_group_ids)
                        or audience_g.program_id = any (v_program_ids)
                      )
                  )
                )
            ) = 1 then min(m.id) filter (
              where m.id is not null
                and (
                  p.id = any (v_parent_ids)
                  or m.id = any (v_member_ids)
                  or exists (
                    select 1
                    from public.members_groups as audience_mg
                    join public.groups as audience_g on audience_g.id = audience_mg.group_id
                    where audience_mg.member_id = m.id
                      and audience_g.club_id = v_club
                      and coalesce(m.active, true)
                      and (
                        audience_g.id = any (v_group_ids)
                        or audience_g.program_id = any (v_program_ids)
                      )
                  )
                )
            )
            else null
          end as member_id,
          p.id as parent_id,
          coalesce(
            array_agg(distinct m.id) filter (
              where m.id is not null
                and (
                  p.id = any (v_parent_ids)
                  or m.id = any (v_member_ids)
                  or exists (
                    select 1
                    from public.members_groups as audience_mg
                    join public.groups as audience_g on audience_g.id = audience_mg.group_id
                    where audience_mg.member_id = m.id
                      and audience_g.club_id = v_club
                      and coalesce(m.active, true)
                      and (
                        audience_g.id = any (v_group_ids)
                        or audience_g.program_id = any (v_program_ids)
                      )
                  )
                )
            ),
            '{}'::bigint[]
          ) as related_member_ids
        from public.parents as p
        left join public.members_parents as mp on mp.parent_id = p.id
        left join public.members as m
          on m.id = mp.member_id
         and m.club_id = v_club
        where p.club_id = v_club
          and (
            p.id = any (v_parent_ids)
            or (
              v_include_guardians
              and exists (
                select 1
                from public.members_parents as link
                join public.members as linked
                  on linked.id = link.member_id
                 and linked.club_id = v_club
                where link.parent_id = p.id
                  and (
                    linked.id = any (v_member_ids)
                    or exists (
                      select 1
                      from public.members_groups as mg
                      join public.groups as g on g.id = mg.group_id
                      where mg.member_id = linked.id
                        and g.club_id = v_club
                        and coalesce(linked.active, true)
                        and (
                          g.id = any (v_group_ids)
                          or g.program_id = any (v_program_ids)
                        )
                    )
                  )
              )
            )
          )
        group by p.id, p.first_name, p.last_name, p.email
      ) as parent_candidates

      union all

      select
        coach_candidates.source_kind,
        coach_candidates.display_name,
        coach_candidates.email_original,
        null::bigint as member_id,
        null::bigint as parent_id,
        coach_candidates.coach_id,
        null::uuid as group_id,
        null::uuid as program_id,
        '{}'::bigint[] as related_member_ids
      from (
        select
          'coach'::text as source_kind,
          btrim(c.first_name || ' ' || c.last_name) as display_name,
          c.email as email_original,
          c.id as coach_id
        from public.coaches as c
        where c.club_id = v_club
          and c.id = any (v_coach_ids)
      ) as coach_candidates
    )
    select
      prepare_candidate_rows.source_kind,
      prepare_candidate_rows.display_name,
      prepare_candidate_rows.email_original,
      prepare_candidate_rows.member_id,
      prepare_candidate_rows.parent_id,
      prepare_candidate_rows.coach_id,
      prepare_candidate_rows.group_id,
      prepare_candidate_rows.program_id,
      prepare_candidate_rows.related_member_ids
    from prepare_candidate_rows
    order by
      coalesce(private.normalize_communication_email(prepare_candidate_rows.email_original), ''),
      prepare_candidate_rows.source_kind,
      prepare_candidate_rows.display_name,
      coalesce(prepare_candidate_rows.member_id, 0),
      coalesce(prepare_candidate_rows.parent_id, 0)
  loop
    v_skip := private.communication_classify_email(v_club, v_draft.category, rec.email_original);
    v_email := private.normalize_communication_email(rec.email_original);
    v_related := coalesce(rec.related_member_ids, '{}'::bigint[]);

    if v_skip is null and v_email is not null then
      select r.id
        into v_existing
      from public.communication_recipients as r
      where r.campaign_id = v_campaign_id
        and r.email_normalized = v_email
        and r.skip_reason is null;

      if v_existing is not null then
        update public.communication_recipients as r
           set related_member_ids = (
             select coalesce(array_agg(distinct value order by value), '{}'::bigint[])
             from unnest(r.related_member_ids || v_related) as value
           ),
           member_id = case
             when (
               select count(distinct value)
               from unnest(r.related_member_ids || v_related) as value
             ) = 1 then r.member_id
             else null
           end
         where r.id = v_existing;
        v_skip := 'duplicate';
      end if;
    end if;

    insert into public.communication_recipients (
      club_id,
      campaign_id,
      email_original,
      email_normalized,
      display_name,
      source_kind,
      member_id,
      parent_id,
      coach_id,
      group_id,
      program_id,
      related_member_ids,
      skip_reason
    ) values (
      v_club,
      v_campaign_id,
      rec.email_original,
      v_email,
      rec.display_name,
      rec.source_kind,
      rec.member_id,
      rec.parent_id,
      rec.coach_id,
      rec.group_id,
      rec.program_id,
      v_related,
      v_skip
    );
  end loop;

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'status', 'draft',
    'queued', false,
    'provider_called', false
  );
exception
  when others then
    get stacked diagnostics
      v_sqlstate = returned_sqlstate,
      v_context = pg_exception_context,
      v_table = table_name,
      v_constraint = constraint_name;

    v_frames := '[]'::jsonb;
    begin
      v_frames := private.sanitize_prepare_exception_frames(v_context);
    exception
      when others then
        v_frames := '[]'::jsonb;
    end;

    return jsonb_build_object(
      'ok', false,
      'code', 'save_failed',
      'diagnostic', jsonb_build_object(
        'sqlstate', case
          when v_sqlstate ~ '^[0-9A-Z]{5}$' then v_sqlstate
          else null
        end,
        'frames', v_frames,
        'table_name', case
          when v_table in (
            'communication_drafts',
            'communication_campaigns',
            'communication_recipients',
            'communication_messages',
            'communication_preferences',
            'communication_suppressions',
            'members',
            'parents',
            'coaches',
            'groups',
            'programs',
            'members_groups',
            'members_parents',
            'profiles'
          ) then v_table
          else null
        end,
        'constraint_name', case
          when v_constraint ~ '^[a-z0-9_]+$' then v_constraint
          else null
        end
      )
    );
end;
$$;

revoke all on function public.prepare_communication_campaign(uuid) from public, anon;
grant execute on function public.prepare_communication_campaign(uuid) to authenticated, service_role;

do $$
declare
  v_campaign_owner name;
begin
  select pg_get_userbyid(c.relowner)
    into v_campaign_owner
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'communication_campaigns';

  if v_campaign_owner is null then
    raise exception 'communications tables are missing';
  end if;

  execute format(
    'alter function public.prepare_communication_campaign(uuid) owner to %I',
    v_campaign_owner
  );
end;
$$;

alter function public.prepare_communication_campaign(uuid) security definer;
alter function public.prepare_communication_campaign(uuid) set search_path = '';

commit;
