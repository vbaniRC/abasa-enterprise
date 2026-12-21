/**
 * Incident control against a disposable local database.
 * Run only through scripts/ci-members-import-1-9-incident.sh.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { createImportRunId } from "./idempotency";
import {
  callLocalImportRpc,
  LOCAL_INCIDENT_IMPORT_DATABASE,
  queryLocalImport,
} from "./local-general-import-adapter";
import {
  buildImportMembersBatchRpcArgs,
  type ImportMemberPersistPayloadWithContact,
} from "./persist-members";

const CLUB_A = "11111111-1111-1111-1111-111111111111";
const MANAGER_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const COACH_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const MANAGER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const database = process.env.LOCAL_IMPORT_TEST_DATABASE;

test(
  "an enrolled operator changes the stop, and a manager imports without a grant",
  { skip: database !== LOCAL_INCIDENT_IMPORT_DATABASE },
  () => {
    const db = database!;
    assert.equal(scalar(db, "select emergency_stop::text from private.member_import_settings"), "true");
    assert.equal(scalar(db, "select writes_enabled::text from private.member_import_settings"), "false");
    assert.equal(scalar(db, "select count(*)::text from private.member_import_incident_operators"), "0");
    assert.equal(
      scalar(db, "select has_function_privilege('anon', 'public.member_import_set_emergency_stop(boolean,text)', 'execute')::text"),
      "false"
    );
    assert.equal(
      scalar(db, "select has_function_privilege('authenticated', 'public.member_import_availability()', 'execute')::text"),
      "true"
    );

    const blocked = rpc(db, MANAGER_A, "public.member_import_set_emergency_stop(false, 'manager must not change this')");
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, "forbidden");
    assert.equal(scalar(db, "select emergency_stop::text from private.member_import_settings"), "true");
    assert.equal(scalar(db, "select count(*)::text from private.member_import_incident_audit"), "0");

    const closed = rpc(db, MANAGER_A, "public.member_import_availability()");
    assert.equal(closed.available, false);
    const coach = rpc(db, COACH_A, "public.member_import_availability()");
    assert.equal(coach.available, false);

    scalar(
      db,
      `insert into private.member_import_incident_operators (profile_id)
       select private.current_profile_id()
       from (select set_config('request.jwt.claim.sub', '${MANAGER_A}', true), set_config('request.jwt.claim.role', 'authenticated', true)) as session
       returning profile_id::text`
    );

    const opened = rpc(
      db,
      MANAGER_A,
      "public.member_import_set_emergency_stop(false, 'owner approved normal operation')"
    );
    assert.equal(opened.ok, true);
    assert.equal(opened.stopped, false);
    assert.equal(scalar(db, "select writes_enabled::text from private.member_import_settings"), "false");
    assert.equal(scalar(db, "select count(*)::text from private.member_import_club_grants where enabled"), "0");

    const available = rpc(db, MANAGER_A, "public.member_import_availability()");
    assert.equal(available.available, true);

    const before = Number(scalar(db, "select count(*)::text from public.members"));
    const oneRun = createImportRunId();
    const one = callLocalImportRpc({
      database: db,
      userId: MANAGER_A,
      args: sampleArgs(oneRun, "LOCAL19-INCIDENT-ONE"),
    });
    assert.equal(one.code, "completed", JSON.stringify(one));
    assert.equal(one.imported_count, 1);

    const two = callLocalImportRpc({
      database: db,
      userId: MANAGER_A,
      args: sampleArgs(createImportRunId(), "LOCAL19-INCIDENT-TWO-A", "LOCAL19-INCIDENT-TWO-B"),
    });
    assert.equal(two.code, "completed", JSON.stringify(two));
    assert.equal(two.imported_count, 2);

    const replay = callLocalImportRpc({
      database: db,
      userId: MANAGER_A,
      args: sampleArgs(oneRun, "LOCAL19-INCIDENT-ONE"),
    });
    assert.equal(replay.idempotent_replay, true);

    const duplicate = callLocalImportRpc({
      database: db,
      userId: MANAGER_A,
      args: sampleArgs(createImportRunId(), "LOCAL19-INCIDENT-ONE"),
    });
    assert.notEqual(duplicate.code, "completed");

    const status = rpc(
      db,
      MANAGER_A,
      `public.member_import_run_status('${oneRun}'::uuid)`
    );
    assert.equal(status.ok, true);
    assert.equal(status.imported_count, 1);
    const otherClub = rpc(
      db,
      MANAGER_B,
      `public.member_import_run_status('${oneRun}'::uuid)`
    );
    assert.equal(otherClub.code, "not_found");

    const stopped = rpc(
      db,
      MANAGER_A,
      "public.member_import_set_emergency_stop(true, 'incident stop after the local proof')"
    );
    assert.equal(stopped.ok, true);
    assert.equal(stopped.stopped, true);
    const refused = callLocalImportRpc({
      database: db,
      userId: MANAGER_A,
      args: sampleArgs(createImportRunId(), "LOCAL19-INCIDENT-BLOCKED"),
    });
    assert.equal(refused.code, "database_emergency_stop");
    assert.equal(
      scalar(db, "select count(*)::text from public.members where external_code = 'LOCAL19-INCIDENT-BLOCKED'"),
      "0"
    );
    assert.equal(Number(scalar(db, "select count(*)::text from public.members")), before + 3);
    scalar(db, "delete from public.members where external_code like 'LOCAL19-INCIDENT-%'");
    scalar(db, "delete from public.member_import_runs where run_id in (select run_id from public.member_import_runs r where r.result::text like '%LOCAL19-INCIDENT-%')");
  }
);

function scalar(db: string, sql: string): string {
  return queryLocalImport(db, sql);
}

function rpc(db: string, userId: string, call: string): Record<string, unknown> {
  const sql = `select (${call})::text from (select set_config('request.jwt.claim.sub', '${userId}', true), set_config('request.jwt.claim.role', 'authenticated', true)) as session`;
  return JSON.parse(queryLocalImport(db, sql)) as Record<string, unknown>;
}

function payload(code: string): ImportMemberPersistPayloadWithContact {
  return {
    club_id: CLUB_A,
    first_name: "Local",
    last_name: "Incident",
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

function sampleArgs(runId: string, ...codes: string[]) {
  return buildImportMembersBatchRpcArgs({
    runId,
    clubId: CLUB_A,
    items: codes.map((code, index) => ({
      rowNumber: index + 2,
      payload: payload(code),
    })),
  });
}
