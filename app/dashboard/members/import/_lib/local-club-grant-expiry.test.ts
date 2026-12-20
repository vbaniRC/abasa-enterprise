/**
 * Members Import 1.8 grant expiry against the temporary local database.
 * Run only through scripts/ci-members-import-1-8-grant-expiry.sh.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createImportRunId } from "./idempotency";
import {
  callLocalImportRpc,
  LOCAL_CLUB_EXPIRY_DATABASE,
  queryLocalImport,
  readLocalImportGate,
  setLocalImportEmergencyStop,
  setLocalImportGate,
} from "./local-general-import-adapter";
import {
  buildImportMembersBatchRpcArgs,
  type ImportMemberPersistPayloadWithContact,
} from "./persist-members";

const CLUB_A = "11111111-1111-1111-1111-111111111111";
const CLUB_B = "22222222-2222-2222-2222-222222222222";
const MANAGER_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const COACH_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const database = process.env.LOCAL_IMPORT_TEST_DATABASE;

test("grant expiry migration stays closed and out of the wizard", () => {
  const wizard = readFileSync(
    "app/dashboard/members/import/_components/ImportWizard.tsx",
    "utf8"
  );
  const actions = readFileSync(
    "app/dashboard/members/import/_lib/import-actions.ts",
    "utf8"
  );
  assert.equal(wizard.includes("member_import_club_grants"), false);
  assert.equal(actions.includes("ABASA_GENERAL_MEMBER_IMPORT=1"), false);
  assert.equal(
    readFileSync("app/dashboard/members/import/_lib/types.ts", "utf8").includes(
      "export const IMPORT_PRODUCTION_WRITES_ENABLED = false"
    ),
    true
  );
  const sql = readFileSync(
    "docs/migrations/members-import-1-8-club-grant-expiry.sql",
    "utf8"
  );
  assert.match(sql, /^begin;/m);
  assert.match(sql, /^commit;$/m);
  assert.match(sql, /expires_at timestamptz/);
  assert.match(sql, /clock_timestamp\(\)/);
  assert.match(sql, /interval '30 minutes'/);
  assert.match(sql, /club_authorization_expired/);
  assert.equal(sql.includes("v_club_authorized or v_writes_enabled"), false);
  assert.equal(/writes_enabled\s*=\s*true/i.test(sql), false);
  assert.equal(/emergency_stop\s*=\s*false/i.test(sql), false);
  assert.equal(sql.includes("insert into public.members"), true);
  assert.equal(LOCAL_CLUB_EXPIRY_DATABASE, "abasa_import_1_8_expiry");
});

test(
  "club grant expiry fails closed on the isolated database",
  { skip: database !== LOCAL_CLUB_EXPIRY_DATABASE },
  async () => {
    const beforeMembers = Number(count("select count(*)::text from public.members"));
    const beforeLedger = Number(count("select count(*)::text from public.member_import_runs"));
    assert.equal(readLocalImportGate(database!), false);
    assert.equal(count("select emergency_stop::text from private.member_import_settings"), "true");
    assert.equal(count("select count(*)::text from private.member_import_club_grants"), "0");

    try {
      setLocalImportEmergencyStop(database!, false);

      const missing = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-NONE-001"));
      assert.equal(missing.code, "club_not_authorized");
      assert.equal(memberCount("LOCAL18EXP-NONE-001"), "0");
      assert.equal(runCount(String(missing.run_id ?? "")), "0");

      setGrant(CLUB_A, false, "clock_timestamp() + interval '10 minutes'");
      const disabled = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-OFF-001"));
      assert.equal(disabled.code, "club_not_authorized");
      assert.equal(memberCount("LOCAL18EXP-OFF-001"), "0");

      setGrant(CLUB_A, true, "null");
      const missingExpiry = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-NULL-001"));
      assert.equal(missingExpiry.code, "club_not_authorized");
      assert.equal(memberCount("LOCAL18EXP-NULL-001"), "0");

      setGrant(CLUB_A, true, "clock_timestamp() - interval '1 minute'");
      const expired = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-PAST-001"));
      assert.equal(expired.code, "club_authorization_expired");
      assert.match(String(expired.message), /authorization has expired/i);
      assert.equal(memberCount("LOCAL18EXP-PAST-001"), "0");
      assert.equal(runCount(String(expired.run_id)), "0");

      const boundary = queryLocalImport(
        database!,
        `begin;
         update private.member_import_club_grants
           set enabled = true, expires_at = clock_timestamp(), updated_at = now(), updated_note = 'exact boundary'
           where club_id = '${CLUB_A}'::uuid;
         select public.import_members_batch('${createImportRunId()}'::uuid, '${jsonArg(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-BOUND-001")).rows}'::jsonb, '${jsonArg(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-BOUND-001")).fp}')::text
           from (select set_config('request.jwt.claim.sub', '${MANAGER_A}', true), set_config('request.jwt.claim.role', 'authenticated', true)) as session;
         commit;`
      );
      const boundaryBody = parseJsonLine(boundary);
      assert.equal(boundaryBody.code, "club_authorization_expired");
      assert.equal(memberCount("LOCAL18EXP-BOUND-001"), "0");

      setGrant(CLUB_A, true, "clock_timestamp() + interval '10 minutes'");
      setLocalImportEmergencyStop(database!, true);
      const stopped = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-STOP-001"));
      assert.equal(stopped.code, "database_emergency_stop");
      assert.equal(memberCount("LOCAL18EXP-STOP-001"), "0");
      setLocalImportEmergencyStop(database!, false);

      setGrant(CLUB_A, false, "null");
      setGrant(CLUB_B, true, "clock_timestamp() + interval '10 minutes'");
      const otherClub = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-OTHER-001"));
      assert.equal(otherClub.code, "club_not_authorized");
      assert.equal(memberCount("LOCAL18EXP-OTHER-001"), "0");
      setGrant(CLUB_B, false, "null");

      setGrant(CLUB_A, true, "clock_timestamp() + interval '10 minutes'");
      const serviceRole = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        jwtRole: "service_role",
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-SERVICE-001"),
      });
      assert.equal(serviceRole.code, "service_role_forbidden");
      assert.equal(memberCount("LOCAL18EXP-SERVICE-001"), "0");

      const coach = callLocalImportRpc({
        database: database!,
        userId: COACH_A,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-COACH-001"),
      });
      assert.equal(coach.code, "forbidden");

      setLocalImportGate(database!, true);
      const legacyOnly = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-LEGACY-001"));
      assert.equal(legacyOnly.code, "legacy_gate_blocked");
      assert.equal(memberCount("LOCAL18EXP-LEGACY-001"), "0");
      setGrant(CLUB_A, false, "null");
      const legacyWithoutGrant = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-LEGACY-002"));
      assert.equal(legacyWithoutGrant.code, "legacy_gate_blocked");
      setLocalImportGate(database!, false);
      setGrant(CLUB_A, true, "clock_timestamp() + interval '10 minutes'");

      const allowedArgs = sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-OK-001");
      const allowed = call(allowedArgs);
      assert.equal(allowed.code, "completed");
      assert.equal(memberCount("LOCAL18EXP-OK-001"), "1");
      assert.equal(memberField("LOCAL18EXP-OK-001", "club_id"), CLUB_A);

      const forgedArgs = sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-FORGED-001");
      const forgedRows = forgedArgs.p_rows as Array<Record<string, unknown>>;
      forgedRows[0] = { ...forgedRows[0], club_id: CLUB_B };
      const forged = call(forgedArgs);
      assert.equal(forged.code, "completed");
      assert.equal(memberField("LOCAL18EXP-FORGED-001", "club_id"), CLUB_A);

      setGrant(CLUB_A, true, "clock_timestamp() - interval '1 minute'");
      const replay = call(allowedArgs);
      assert.equal(replay.code, "completed");
      assert.equal(replay.idempotent_replay, true);
      assert.equal(memberCount("LOCAL18EXP-OK-001"), "1");
      const afterExpiry = call(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-AFTER-001"));
      assert.equal(afterExpiry.code, "club_authorization_expired");
      assert.equal(memberCount("LOCAL18EXP-AFTER-001"), "0");

      setGrant(CLUB_A, true, "clock_timestamp() + interval '10 minutes'");
      const rollbackRun = createImportRunId();
      const rollback = call({
        ...buildImportMembersBatchRpcArgs({
          runId: rollbackRun,
          clubId: CLUB_A,
          items: [
            rowItem(2, "LOCAL18EXP-ROLLBACK-001", null),
            rowItem(3, "LOCAL18EXP-ROLLBACK-002", "local18exp-ok@example.test"),
          ],
        }),
      });
      assert.equal(memberCount("LOCAL18EXP-OK-001"), "1");
      const collision = call(
        buildImportMembersBatchRpcArgs({
          runId: createImportRunId(),
          clubId: CLUB_A,
          items: [
            rowItem(2, "LOCAL18EXP-ROLLBACK-003", null),
            rowItem(3, "LOCAL18EXP-ROLLBACK-004", "local18exp-ok@example.test"),
          ],
        })
      );
      assert.equal(collision.code, "failed");
      assert.equal(memberCount("LOCAL18EXP-ROLLBACK-003"), "0");
      assert.equal(memberCount("LOCAL18EXP-ROLLBACK-004"), "0");
      assert.equal(memberCount("LOCAL18EXP-OK-001"), "1");
      assert.equal(ledgerStatus(String(collision.run_id)), "failed");
      void rollback;

      setGrant(CLUB_A, true, "clock_timestamp() + interval '10 minutes'");
      const concurrentRun = createImportRunId();
      const concurrentArgs = sampleArgs(concurrentRun, CLUB_A, "LOCAL18EXP-CONC-001");
      const [first, second] = await Promise.all([
        callProcess(concurrentArgs),
        callProcess(concurrentArgs),
      ]);
      assert.equal(memberCount("LOCAL18EXP-CONC-001"), "1");
      const codes = [first.code, second.code].sort();
      assert.ok(
        codes.includes("completed") || codes.includes("idempotent_replay"),
        JSON.stringify(codes)
      );

      const slept = queryLocalImport(
        database!,
        `begin;
         update private.member_import_settings
           set emergency_stop = false, updated_at = now(), updated_note = 'expiry clock'
           where id;
         insert into private.member_import_club_grants (club_id, enabled, updated_at, updated_note, expires_at)
         values ('${CLUB_A}'::uuid, true, now(), 'expiry clock', now() + interval '1 second')
         on conflict (club_id) do update
           set enabled = true, updated_at = now(), updated_note = 'expiry clock', expires_at = now() + interval '1 second';
         select pg_sleep(2);
         select jsonb_build_object(
           'now_before', now() < g.expires_at,
           'clock_before', clock_timestamp() < g.expires_at,
           'rpc', public.import_members_batch('${createImportRunId()}'::uuid, '${jsonArg(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-SLEEP-001")).rows}'::jsonb, '${jsonArg(sampleArgs(createImportRunId(), CLUB_A, "LOCAL18EXP-SLEEP-001")).fp}')
         )::text
         from private.member_import_club_grants as g
         cross join (select set_config('request.jwt.claim.sub', '${MANAGER_A}', true), set_config('request.jwt.claim.role', 'authenticated', true)) as session
         where g.club_id = '${CLUB_A}'::uuid;
         commit;`
      );
      const sleptBody = parseJsonLine(slept) as {
        now_before: boolean;
        clock_before: boolean;
        rpc: Record<string, unknown>;
      };
      assert.equal(sleptBody.now_before, true);
      assert.equal(sleptBody.clock_before, false);
      assert.equal(sleptBody.rpc.code, "club_authorization_expired");
      assert.equal(memberCount("LOCAL18EXP-SLEEP-001"), "0");

      assert.throws(
        () => setGrant(CLUB_A, true, "clock_timestamp() + interval '30 minutes 1 second'"),
        /30 minutes/
      );
      setGrant(CLUB_A, false, "clock_timestamp() + interval '30 minutes'");
      const stored = count(
        `select enabled::text || '|' || (expires_at > clock_timestamp())::text || '|' || (expires_at <= clock_timestamp() + interval '30 minutes')::text from private.member_import_club_grants where club_id = '${CLUB_A}'`
      );
      assert.equal(stored, "false|true|true");

      assert.equal(Number(count("select count(*)::text from public.members")), beforeMembers + 3);
      assert.ok(Number(count("select count(*)::text from public.member_import_runs")) > beforeLedger);
      void rollbackRun;
    } finally {
      setGrant(CLUB_A, false, "null");
      setGrant(CLUB_B, false, "null");
      setLocalImportEmergencyStop(database!, true);
      setLocalImportGate(database!, false);
      assert.equal(readLocalImportGate(database!), false);
      assert.equal(count("select emergency_stop::text from private.member_import_settings"), "true");
      assert.equal(count("select count(*)::text from private.member_import_club_grants where enabled"), "0");
    }
  }
);

function parseJsonLine(output: string): Record<string, unknown> {
  const line = output
    .split("\n")
    .map((item) => item.trim())
    .filter((item) => item.startsWith("{"))
    .at(-1);
  if (!line) {
    throw new Error(output);
  }
  return JSON.parse(line) as Record<string, unknown>;
}

function count(sql: string): string {
  return queryLocalImport(database!, sql);
}

function memberCount(code: string): string {
  return count(
    `select count(*)::text from public.members where external_code = '${code}'`
  );
}

function memberField(code: string, field: string): string {
  return count(
    `select coalesce(${field}::text, '') from public.members where external_code = '${code}'`
  );
}

function runCount(runId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) return "0";
  return count(
    `select count(*)::text from public.member_import_runs where run_id = '${runId}'`
  );
}

function ledgerStatus(runId: string): string {
  return count(
    `select status from public.member_import_runs where run_id = '${runId}'`
  );
}

function setGrant(clubId: string, enabled: boolean, expiresSql: string): void {
  queryLocalImport(
    database!,
    `insert into private.member_import_club_grants (club_id, enabled, updated_at, updated_note, expires_at)
     values ('${clubId}'::uuid, ${enabled ? "true" : "false"}, now(), 'expiry test', ${expiresSql})
     on conflict (club_id) do update
     set enabled = excluded.enabled,
         updated_at = now(),
         updated_note = excluded.updated_note,
         expires_at = excluded.expires_at;`
  );
}

function call(args: {
  p_run_id: string;
  p_rows: unknown;
  p_payload_fingerprint: string;
}): Record<string, unknown> {
  return callLocalImportRpc({
    database: database!,
    userId: MANAGER_A,
    args,
  });
}

function sampleArgs(runId: string, clubId: string, code: string) {
  return buildImportMembersBatchRpcArgs({
    runId,
    clubId,
    items: [rowItem(2, code, code === "LOCAL18EXP-OK-001" ? "local18exp-ok@example.test" : null)],
  });
}

function rowItem(rowNumber: number, code: string, email: string | null) {
  const payload: ImportMemberPersistPayloadWithContact = {
    club_id: CLUB_A,
    first_name: "Test",
    last_name: "Row",
    email,
    family_contact_email: null,
    phone: null,
    date_of_birth: null,
    external_code: code,
    oib: null,
    gender: null,
    address: null,
    active: true,
    email_disposition: email ? "member_email" : "none",
  };
  return { rowNumber, payload };
}

function jsonArg(args: {
  p_rows: unknown;
  p_payload_fingerprint: string;
}): { rows: string; fp: string } {
  return {
    rows: JSON.stringify(args.p_rows).replace(/'/g, "''"),
    fp: args.p_payload_fingerprint,
  };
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
        LOCAL_CLUB_EXPIRY_DATABASE,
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
    child.on("close", (status) => {
      if (status !== 0) {
        reject(new Error(stderr || stdout));
        return;
      }
      resolve(JSON.parse(stdout.trim()) as Record<string, unknown>);
    });
    child.stdin.end(sql);
  });
}
