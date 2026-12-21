/**
 * One-member live guard against a disposable local database.
 * Run only through scripts/ci-members-import-1-8-one-member.sh.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";

import { createImportRunId } from "./idempotency";
import {
  callLocalImportRpc,
  LOCAL_ONE_MEMBER_DATABASE,
  queryLocalImport,
  setLocalImportEmergencyStop,
  setLocalImportGate,
} from "./local-general-import-adapter";
import {
  buildImportMembersBatchRpcArgs,
  type ImportMemberPersistPayloadWithContact,
} from "./persist-members";

const CLUB_A = "11111111-1111-1111-1111-111111111111";
const CLUB_B = "22222222-2222-2222-2222-222222222222";
const GK_AURA = "8d68c250-ee1d-4f72-b2f1-474078e4a177";
const MANAGER_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const MANAGER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const database = process.env.LOCAL_IMPORT_TEST_DATABASE;

test(
  "one-member guard is fail-closed until enabled and single-use after that",
  { skip: database !== LOCAL_ONE_MEMBER_DATABASE },
  async () => {
    const db = database!;
    const beforeMembers = count("select count(*)::text from public.members");
    const beforeLedger = count("select count(*)::text from public.member_import_runs");
    const beforeParents = count("select count(*)::text from public.parents");
    assert.equal(count("select writes_enabled::text from private.member_import_settings"), "false");
    assert.equal(count("select emergency_stop::text from private.member_import_settings"), "true");
    assert.equal(count("select count(*)::text from private.member_import_club_grants where enabled"), "0");
    assert.equal(count("select enabled::text from private.member_import_one_member_guard"), "false");
    assert.equal(count("select (consumed_at is null)::text from private.member_import_one_member_guard"), "true");

    try {
      setLocalImportEmergencyStop(db, false);
      const missing = call(
        MANAGER_A,
        rowArgs(createImportRunId(), CLUB_A, {
          first_name: "Maja",
          last_name: "Testaura",
          external_code: "AURA-LIVE-001",
          date_of_birth: "2014-06-01",
        })
      );
      assert.equal(missing.code, "club_not_authorized");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(count("select count(*)::text from public.member_import_runs"), beforeLedger);

      setGrant(CLUB_A, true);
      const future = call(
        MANAGER_A,
        rowArgs(createImportRunId(), CLUB_A, {
          first_name: "Local",
          last_name: "Future",
          external_code: "LOCAL18ONE-FUTURE-001",
          date_of_birth: null,
        })
      );
      assert.equal(future.code, "completed");
      assert.equal(memberCount("LOCAL18ONE-FUTURE-001"), "1");
      queryLocalImport(
        db,
        `delete from public.members where external_code = 'LOCAL18ONE-FUTURE-001';
         delete from public.member_import_runs where run_id = '${future.run_id}'::uuid;`
      );
      assert.equal(count("select count(*)::text from public.members"), beforeMembers);
      setGrant(CLUB_A, false);

      setGrant(CLUB_A, true);
      installTrigger(
        "enable",
        `update private.member_import_one_member_guard
         set enabled = true,
             expires_at = clock_timestamp() + interval '19 minutes'
         where id;
         return new;`
      );
      const enabledMidFlight = call(
        MANAGER_A,
        rowArgs(createImportRunId(), CLUB_A, {
          first_name: "Local",
          last_name: "Other",
          external_code: "LOCAL18ONE-RACE-001",
          date_of_birth: null,
        })
      );
      assert.equal(enabledMidFlight.code, "one_member_rejected");
      assert.equal(memberCount("LOCAL18ONE-RACE-001"), "0");
      assert.equal(count("select enabled::text from private.member_import_one_member_guard"), "false");
      assert.equal(
        count("select (consumed_at is null)::text from private.member_import_one_member_guard"),
        "true"
      );
      dropTrigger("enable");
      setGrant(CLUB_A, false);

      queryLocalImport(
        db,
        `insert into public.club (id, name)
         values ('${GK_AURA}'::uuid, 'GK AURA isolated')
         on conflict (id) do nothing;
         update public.profiles
         set club_id = '${GK_AURA}'::uuid
         where user_id = '${MANAGER_A}'::uuid;`
      );
      setGrant(GK_AURA, true);
      enableGuard();

      const active = status(MANAGER_A);
      assert.equal(active.state, "active");
      assert.equal(status(MANAGER_B).state, "wrong_club");
      const serviceStatus = queryLocalImport(
        db,
        `select public.member_import_one_member_guard_status()::text
         from (select set_config('request.jwt.claim.sub', '${MANAGER_A}', true), set_config('request.jwt.claim.role', 'service_role', true)) as session;`
      );
      assert.equal(JSON.parse(serviceStatus).state, "unavailable");

      const denied: Array<[string, ReturnType<typeof approvedArgs>]> = [
        ["name", approvedArgs(createImportRunId(), { first_name: "Ana" })],
        ["code", approvedArgs(createImportRunId(), { external_code: "AURA-LIVE-002" })],
        ["dob", approvedArgs(createImportRunId(), { date_of_birth: "2014-06-02" })],
        ["email", approvedArgs(createImportRunId(), { email: "maja@example.test" })],
        ["phone", approvedArgs(createImportRunId(), { phone: "091000000" })],
        ["oib", approvedArgs(createImportRunId(), { oib: "12345678901" })],
        ["gender", approvedArgs(createImportRunId(), { gender: "F" })],
        ["address", approvedArgs(createImportRunId(), { address: "Ulica 1" })],
        [
          "family",
          approvedArgs(createImportRunId(), { family_contact_email: "family@example.test" }),
        ],
        ["empty", buildImportMembersBatchRpcArgs({ runId: createImportRunId(), clubId: GK_AURA, items: [] })],
        [
          "multi",
          buildImportMembersBatchRpcArgs({
            runId: createImportRunId(),
            clubId: GK_AURA,
            items: [
              row("AURA-LIVE-001"),
              row("AURA-LIVE-002", { external_code: "AURA-LIVE-002" }),
            ],
          }),
        ],
      ];
      for (const [label, args] of denied) {
        const result = call(MANAGER_A, args);
        assert.equal(result.code, "one_member_rejected", label);
        assert.equal(memberCount("AURA-LIVE-001"), "0", label);
        assert.equal(runCount(String(result.run_id)), "0", label);
      }

      setGrant(CLUB_B, true);
      const wrongClub = call(
        MANAGER_B,
        rowArgs(createImportRunId(), CLUB_B, {
          first_name: "Maja",
          last_name: "Testaura",
          external_code: "AURA-LIVE-001",
          date_of_birth: "2014-06-01",
        })
      );
      assert.equal(wrongClub.code, "one_member_wrong_club");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(runCount(String(wrongClub.run_id)), "0");
      setGrant(CLUB_B, false);

      const service = callLocalImportRpc({
        database: db,
        userId: MANAGER_A,
        args: approvedArgs(createImportRunId()),
        jwtRole: "service_role",
      });
      assert.equal(service.code, "service_role_forbidden");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.throws(() =>
        queryLocalImport(
          db,
          `set role authenticated;
           update private.member_import_one_member_guard set enabled = false where id;`
        )
      );
      assert.equal(count("select enabled::text from private.member_import_one_member_guard"), "true");

      assert.throws(() =>
        queryLocalImport(
          db,
          `update private.member_import_one_member_guard
           set expires_at = clock_timestamp() + interval '21 minutes'
           where id;`
        )
      );
      assert.equal(count("select enabled::text from private.member_import_one_member_guard"), "true");

      queryLocalImport(
        db,
        `update private.member_import_one_member_guard
         set expires_at = clock_timestamp() - interval '1 second'
         where id;`
      );
      const expired = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(expired.code, "one_member_expired");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(runCount(String(expired.run_id)), "0");
      enableGuard();

      setLocalImportEmergencyStop(db, true);
      const stopped = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(stopped.code, "database_emergency_stop");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(runCount(String(stopped.run_id)), "0");
      setLocalImportEmergencyStop(db, false);

      installTrigger(
        "expire",
        `update private.member_import_one_member_guard
         set expires_at = clock_timestamp() - interval '1 second'
         where id;
         return new;`
      );
      const expiredMid = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(expiredMid.code, "one_member_expired");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(count("select (consumed_at is null)::text from private.member_import_one_member_guard"), "true");
      assert.equal(runCount(String(expiredMid.run_id)), "1");
      dropTrigger("expire");
      enableGuard();

      installTrigger(
        "stop",
        `update private.member_import_settings
         set emergency_stop = true
         where id;
         return new;`
      );
      const stoppedMid = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(stoppedMid.code, "database_emergency_stop");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(count("select emergency_stop::text from private.member_import_settings"), "false");
      assert.equal(count("select (consumed_at is null)::text from private.member_import_one_member_guard"), "true");
      dropTrigger("stop");

      installTrigger(
        "fail",
        `if new.external_code = 'AURA-LIVE-001' then
           raise exception 'forced batch failure';
         end if;
         return new;`
      );
      const failed = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(failed.code, "failed");
      assert.equal(memberCount("AURA-LIVE-001"), "0");
      assert.equal(count("select (consumed_at is null)::text from private.member_import_one_member_guard"), "true");
      assert.equal(
        count(`select status from public.member_import_runs where run_id = '${failed.run_id}'::uuid`),
        "failed"
      );
      dropTrigger("fail");
      const failedReplay = call(MANAGER_A, approvedArgs(String(failed.run_id)));
      assert.equal(failedReplay.idempotent_replay, true);
      assert.equal(failedReplay.code, "failed");
      assert.equal(memberCount("AURA-LIVE-001"), "0");

      const left = createImportRunId();
      const right = createImportRunId();
      const pair = await Promise.all([
        callProcess(approvedArgs(left)),
        callProcess(approvedArgs(right)),
      ]);
      const codes = pair.map((result) => result.code).sort();
      assert.deepEqual(codes, ["completed", "one_member_consumed"]);
      assert.equal(memberCount("AURA-LIVE-001"), "1");
      assert.equal(
        count(
          `select count(*)::text from public.member_import_runs
           where run_id in ('${left}'::uuid, '${right}'::uuid)`
        ),
        "1"
      );
      const winner = pair.find((result) => result.code === "completed");
      assert.ok(winner);
      const replay = call(MANAGER_A, approvedArgs(String(winner.run_id)));
      assert.equal(replay.code, "completed");
      assert.equal(replay.idempotent_replay, true);
      assert.equal(memberCount("AURA-LIVE-001"), "1");

      const second = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(second.code, "one_member_consumed");
      assert.equal(memberCount("AURA-LIVE-001"), "1");
      assert.equal(runCount(String(second.run_id)), "0");

      queryLocalImport(
        db,
        `update private.member_import_one_member_guard
         set expires_at = clock_timestamp() - interval '1 second'
         where id;`
      );
      const replayExpired = call(MANAGER_A, approvedArgs(String(winner.run_id)));
      assert.equal(replayExpired.code, "completed");
      assert.equal(replayExpired.idempotent_replay, true);
      assert.equal(memberCount("AURA-LIVE-001"), "1");
      const afterExpiry = call(MANAGER_A, approvedArgs(createImportRunId()));
      assert.equal(afterExpiry.code, "one_member_consumed");
      assert.equal(runCount(String(afterExpiry.run_id)), "0");

      resetConsumption();
      const same = createImportRunId();
      const samePair = await Promise.all([
        callProcess(approvedArgs(same)),
        callProcess(approvedArgs(same)),
      ]);
      assert.equal(samePair.filter((result) => result.code === "completed").length, 2);
      assert.equal(
        samePair.filter((result) => result.idempotent_replay === true).length,
        1
      );
      assert.equal(memberCount("AURA-LIVE-001"), "1");
      assert.equal(runCount(same), "1");
      assert.equal(count("select count(*)::text from public.parents"), beforeParents);
      assert.equal(count("select writes_enabled::text from private.member_import_settings"), "false");
    } finally {
      dropTrigger("expire");
      dropTrigger("stop");
      dropTrigger("fail");
      dropTrigger("enable");
      queryLocalImport(
        db,
        `update private.member_import_one_member_guard
         set enabled = false,
             expires_at = clock_timestamp(),
             updated_note = 'isolated test cleanup'
         where id;
         update private.member_import_club_grants
         set enabled = false, updated_note = 'isolated test cleanup';
         update public.profiles
         set club_id = '${CLUB_A}'::uuid
         where user_id = '${MANAGER_A}'::uuid;`
      );
      setLocalImportEmergencyStop(db, true);
      setLocalImportGate(db, false);
    }
  }
);

function count(sql: string): string {
  return queryLocalImport(database!, sql);
}

function memberCount(code: string): string {
  return count(
    `select count(*)::text from public.members where external_code = '${code}'`
  );
}

function runCount(runId: string): string {
  return count(
    `select count(*)::text from public.member_import_runs where run_id = '${runId}'::uuid`
  );
}

function setGrant(clubId: string, enabled: boolean): void {
  queryLocalImport(
    database!,
    `insert into private.member_import_club_grants (club_id, enabled, updated_at, updated_note, expires_at)
     values ('${clubId}'::uuid, ${enabled ? "true" : "false"}, now(), 'one-member test',
       case when ${enabled ? "true" : "false"} then clock_timestamp() + interval '19 minutes' else null end)
     on conflict (club_id) do update
     set enabled = excluded.enabled,
         updated_at = now(),
         updated_note = excluded.updated_note,
         expires_at = excluded.expires_at;`
  );
}

function enableGuard(): void {
  queryLocalImport(
    database!,
    `update private.member_import_one_member_guard
     set enabled = true,
         expires_at = clock_timestamp() + interval '19 minutes',
         updated_at = clock_timestamp(),
         updated_note = 'isolated test enable'
     where id and consumed_at is null;`
  );
}

function resetConsumption(): void {
  queryLocalImport(
    database!,
    `delete from public.members
     where club_id = '${GK_AURA}'::uuid and external_code = 'AURA-LIVE-001';
     delete from public.member_import_runs where club_id = '${GK_AURA}'::uuid;
     update private.member_import_one_member_guard
     set consumed_at = null,
         consumed_run_id = null,
         enabled = true,
         expires_at = clock_timestamp() + interval '19 minutes',
         updated_note = 'isolated test reset'
     where id;`
  );
}

function status(userId: string): { state?: string } {
  const raw = queryLocalImport(
    database!,
    `select public.member_import_one_member_guard_status()::text
     from (select set_config('request.jwt.claim.sub', '${userId}', true), set_config('request.jwt.claim.role', 'authenticated', true)) as session;`
  );
  return JSON.parse(raw) as { state?: string };
}

function call(
  userId: string,
  args: { p_run_id: string; p_rows: unknown; p_payload_fingerprint: string }
): Record<string, unknown> {
  return callLocalImportRpc({ database: database!, userId, args });
}

function approvedArgs(
  runId: string,
  patch: Partial<ImportMemberPersistPayloadWithContact> = {}
) {
  return rowArgs(runId, GK_AURA, patch);
}

function rowArgs(
  runId: string,
  clubId: string,
  patch: Partial<ImportMemberPersistPayloadWithContact>
) {
  return buildImportMembersBatchRpcArgs({
    runId,
    clubId,
    items: [row(patch.external_code ?? "AURA-LIVE-001", patch)],
  });
}

function row(
  code: string,
  patch: Partial<ImportMemberPersistPayloadWithContact> = {}
): { rowNumber: number; payload: ImportMemberPersistPayloadWithContact } {
  return {
    rowNumber: 2,
    payload: {
      club_id: GK_AURA,
      first_name: "Maja",
      last_name: "Testaura",
      external_code: code,
      date_of_birth: "2014-06-01",
      email: null,
      family_contact_email: null,
      phone: null,
      oib: null,
      gender: null,
      address: null,
      active: true,
      email_disposition: "none",
      ...patch,
    },
  };
}

function installTrigger(name: string, body: string): void {
  queryLocalImport(
    database!,
    `create or replace function public._one_member_test_${name}()
     returns trigger
     language plpgsql
     as $fn$
     begin
       ${body}
     end;
     $fn$;
     drop trigger if exists _one_member_test_${name} on public.members;
     create trigger _one_member_test_${name}
     before insert on public.members
     for each row
     execute function public._one_member_test_${name}();`
  );
}

function dropTrigger(name: string): void {
  queryLocalImport(
    database!,
    `drop trigger if exists _one_member_test_${name} on public.members;
     drop function if exists public._one_member_test_${name}();`
  );
}

function callProcess(args: {
  p_run_id: string;
  p_rows: unknown;
  p_payload_fingerprint: string;
}): Promise<Record<string, unknown>> {
  const sql = `select public.import_members_batch('${args.p_run_id}'::uuid, '${JSON.stringify(args.p_rows).replace(/'/g, "''")}'::jsonb, '${args.p_payload_fingerprint}')::text from (select set_config('request.jwt.claim.sub', '${MANAGER_A}', true), set_config('request.jwt.claim.role', 'authenticated', true)) as session;`;
  return new Promise((resolve, reject) => {
    const child = spawn(
      "sudo",
      [
        "-n",
        "-u",
        "postgres",
        "env",
        "-i",
        "PATH=/usr/bin:/bin",
        "PGHOST=/var/run/postgresql",
        "PGPORT=5432",
        "PGUSER=postgres",
        "psql",
        "-d",
        LOCAL_ONE_MEMBER_DATABASE,
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-f",
        "-",
      ],
      { stdio: ["pipe", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (statusCode) => {
      if (statusCode !== 0) {
        reject(new Error(stderr || stdout));
        return;
      }
      resolve(JSON.parse(stdout.trim()) as Record<string, unknown>);
    });
    child.stdin.end(sql);
  });
}
