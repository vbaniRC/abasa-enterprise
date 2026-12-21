/**
 * Members Import 1.9 against a disposable local database.
 * Run only through scripts/ci-members-import-1-9-manager.sh.
 * The script clones abasa_import_1_6_ci and never writes to it.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";

import { createImportRunId } from "./idempotency";
import {
  callLocalImportRpc,
  LOCAL_MANAGER_IMPORT_DATABASE,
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
const MANAGER_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const COACH_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const MANAGER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const database = process.env.LOCAL_IMPORT_TEST_DATABASE;

test(
  "a club manager imports without a grant, and the emergency stop still blocks",
  { skip: database !== LOCAL_MANAGER_IMPORT_DATABASE },
  async () => {
    const db = database!;
    const beforeMembers = count("select count(*)::text from public.members");
    assert.equal(count("select writes_enabled::text from private.member_import_settings"), "false");
    assert.equal(count("select emergency_stop::text from private.member_import_settings"), "true");
    assert.equal(
      count("select count(*)::text from private.member_import_club_grants where enabled"),
      "0"
    );

    const stopped = call(MANAGER_A, sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-STOP"));
    assert.equal(stopped.code, "database_emergency_stop");
    assert.equal(count("select count(*)::text from public.members"), beforeMembers);

    setLocalImportEmergencyStop(db, false);
    try {
      assert.equal(
        count("select count(*)::text from private.member_import_club_grants where enabled"),
        "0"
      );

      const oneRun = createImportRunId();
      const one = call(MANAGER_A, sampleArgs(oneRun, CLUB_A, "LOCAL19-ONE"));
      assert.equal(one.code, "completed", JSON.stringify(one));
      assert.equal(one.imported_count, 1);
      assert.equal(memberField("LOCAL19-ONE", "club_id"), CLUB_A);
      assert.equal(memberField("LOCAL19-ONE", "email"), "");
      assert.equal(ledgerStatus(oneRun), "completed");

      const replay = call(MANAGER_A, sampleArgs(oneRun, CLUB_A, "LOCAL19-ONE"));
      assert.equal(replay.idempotent_replay, true);
      assert.equal(
        count("select count(*)::text from public.members where external_code = 'LOCAL19-ONE'"),
        "1"
      );

      const two = call(
        MANAGER_A,
        sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-TWO-A", "LOCAL19-TWO-B")
      );
      assert.equal(two.code, "completed", JSON.stringify(two));
      assert.equal(two.imported_count, 2);

      const duplicate = call(
        MANAGER_A,
        sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-ONE")
      );
      assert.notEqual(duplicate.code, "completed");
      assert.equal(
        count("select count(*)::text from public.members where external_code = 'LOCAL19-ONE'"),
        "1"
      );

      const formula = call(
        MANAGER_A,
        sampleArgs(createImportRunId(), CLUB_A, { first_name: "=1+1" })
      );
      assert.equal(formula.code, "completed", JSON.stringify(formula));
      assert.equal(memberField("LOCAL19-FORMULA", "first_name"), "=1+1");

      const forged = call(
        MANAGER_A,
        sampleArgs(createImportRunId(), CLUB_B, "LOCAL19-FORGED")
      );
      assert.equal(forged.code, "fingerprint_mismatch");
      assert.equal(
        count("select count(*)::text from public.members where external_code = 'LOCAL19-FORGED'"),
        "0"
      );

      const otherClub = call(
        MANAGER_B,
        sampleArgs(createImportRunId(), CLUB_B, "LOCAL19-CLUB-B")
      );
      assert.equal(otherClub.code, "completed", JSON.stringify(otherClub));
      assert.equal(memberField("LOCAL19-CLUB-B", "club_id"), CLUB_B);

      setLocalImportGate(db, true);
      const legacy = call(MANAGER_A, sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-LEGACY"));
      assert.equal(legacy.code, "legacy_gate_blocked");
      setLocalImportGate(db, false);
      assert.equal(
        count("select count(*)::text from public.members where external_code = 'LOCAL19-LEGACY'"),
        "0"
      );

      const service = callLocalImportRpc({
        database: db,
        userId: MANAGER_A,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-SERVICE"),
        jwtRole: "service_role",
      });
      assert.equal(service.code, "service_role_forbidden");
      const coach = call(COACH_A, sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-COACH"));
      assert.equal(coach.code, "forbidden");
      const anonymous = callLocalImportRpc({
        database: db,
        userId: MANAGER_A,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-ANON"),
        anonymous: true,
      });
      assert.equal(anonymous.code, "unauthenticated");

      const started = Date.now();
      const hundred = call(
        MANAGER_A,
        sampleArgs(
          createImportRunId(),
          CLUB_A,
          ...Array.from({ length: 100 }, (_, index) => `LOCAL19-N${index}`)
        )
      );
      const elapsed = Date.now() - started;
      assert.equal(hundred.code, "completed", JSON.stringify(hundred));
      assert.equal(hundred.imported_count, 100);
      assert.ok(elapsed < 30_000, `100-row import took ${elapsed}ms`);
      console.info(`LOCAL19_HUNDRED_MS ${elapsed}`);

      const capStarted = Date.now();
      const cap = call(
        MANAGER_A,
        sampleArgs(
          createImportRunId(),
          CLUB_A,
          ...Array.from({ length: 500 }, (_, index) => `LOCAL19-CAP${index}`)
        )
      );
      const capElapsed = Date.now() - capStarted;
      assert.equal(cap.code, "completed", JSON.stringify({ code: cap.code, count: cap.imported_count }));
      assert.equal(cap.imported_count, 500);
      assert.ok(capElapsed < 60_000, `500-row import took ${capElapsed}ms`);
      console.info(`LOCAL19_CAP_MS ${capElapsed}`);
      assert.throws(() =>
        sampleArgs(
          createImportRunId(),
          CLUB_A,
          ...Array.from({ length: 501 }, (_, index) => `LOCAL19-OVER${index}`)
        )
      );

      const [left, right] = await Promise.all([
        callAsync(sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-RACE")),
        callAsync(sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-RACE")),
      ]);
      const codes = [left.code, right.code].sort();
      assert.equal(codes.filter((code) => code === "completed").length, 1, JSON.stringify(codes));
      assert.equal(
        count("select count(*)::text from public.members where external_code = 'LOCAL19-RACE'"),
        "1"
      );

      setLocalImportEmergencyStop(db, true);
      const stoppedAgain = call(
        MANAGER_A,
        sampleArgs(createImportRunId(), CLUB_A, "LOCAL19-STOP-AGAIN")
      );
      assert.equal(stoppedAgain.code, "database_emergency_stop");
      assert.equal(
        count("select count(*)::text from private.member_import_club_grants where enabled"),
        "0"
      );
    } finally {
      setLocalImportEmergencyStop(db, true);
      setLocalImportGate(db, false);
      queryLocalImport(db, "delete from public.members where external_code like 'LOCAL19-%';");
    }
  }
);

function count(sql: string): string {
  return queryLocalImport(database!, sql);
}

function memberField(code: string, field: string): string {
  return count(
    `select coalesce(${field}::text, '') from public.members where external_code = '${code}'`
  );
}

function ledgerStatus(runId: string): string {
  return count(
    `select status from public.member_import_runs where run_id = '${runId}'`
  );
}

function call(userId: string, args: ReturnType<typeof sampleArgs>) {
  return callLocalImportRpc({ database: database!, userId, args });
}

function payload(code: string): ImportMemberPersistPayloadWithContact {
  return {
    club_id: CLUB_A,
    first_name: "Test",
    last_name: "Row",
    email: null,
    family_contact_email: null,
    phone: null,
    date_of_birth: null,
    external_code: code,
    oib: null,
    gender: null,
    address: null,
    active: true,
    email_disposition: "none",
  };
}

function sampleArgs(
  runId: string,
  clubId: string,
  ...codes: Array<string | { first_name: string }>
) {
  const items = codes.map((entry, index) => {
    const code = typeof entry === "string" ? entry : `LOCAL19-FORMULA`;
    const firstName = typeof entry === "string" ? "Test" : entry.first_name;
    return {
      rowNumber: index + 2,
      payload: {
        ...payload(code),
        first_name: firstName,
        club_id: clubId,
      },
    };
  });
  return buildImportMembersBatchRpcArgs({ runId, clubId, items });
}

function callAsync(args: ReturnType<typeof sampleArgs>): Promise<Record<string, unknown>> {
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
        database!,
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        sql,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (status) => {
      if (status !== 0) {
        reject(new Error(stderr || stdout));
        return;
      }
      resolve(JSON.parse(stdout.trim()) as Record<string, unknown>);
    });
  });
}
