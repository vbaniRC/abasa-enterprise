/**
 * Members Import 1.8 club authorization against the temporary local database.
 * Run only through scripts/ci-members-import-1-8-club-auth.sh.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import ExcelJS from "exceljs";

import { createImportRunId } from "./idempotency";
import {
  callLocalImportRpc,
  executeLocalGeneralImport,
  LOCAL_CLUB_AUTH_DATABASE,
  planLocalGeneralImport,
  queryLocalImport,
  readLocalImportGate,
  setLocalClubImportGrant,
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

test("club authorization SQL stays out of production import code", () => {
  const files = [
    "app/dashboard/members/import/_lib/import-actions.ts",
    "app/dashboard/members/import/_components/ImportWizard.tsx",
    "app/dashboard/members/import/_lib/execute.ts",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(source.includes("member_import_club_grants"), false);
    assert.equal(source.includes("LOCAL_CLUB_AUTH_DATABASE"), false);
  }
  const sql = readFileSync(
    "docs/migrations/members-import-1-8-club-authorization.sql",
    "utf8"
  );
  assert.equal(/set\s+writes_enabled\s*=\s*true/i.test(sql), false);
  assert.match(sql, /revoke execute on function public\.import_members_batch\(uuid, jsonb, text\) from service_role/i);
  assert.match(sql, /database_emergency_stop/);
  assert.match(sql, /club_not_authorized/);
  assert.match(sql, /service_role_forbidden/);
  assert.equal(LOCAL_CLUB_AUTH_DATABASE, "abasa_import_1_8_auth");
});

test(
  "club grants authorize one club without the global write flag",
  { skip: database !== LOCAL_CLUB_AUTH_DATABASE },
  async () => {
    const actorA = { userId: MANAGER_A, requestedClubId: CLUB_A };
    const beforeMembers = count("select count(*)::text from public.members");
    const beforeExisting = count(
      "select md5(coalesce(string_agg(id::text || '|' || coalesce(external_code,'') || '|' || first_name || '|' || last_name || '|' || coalesce(email,'') || '|' || coalesce(date_of_birth::text,'') || '|' || club_id::text || '|' || active::text, ',' order by id), '')) from public.members"
    );
    assert.equal(readLocalImportGate(database!), false);
    assert.equal(count("select emergency_stop::text from private.member_import_settings"), "true");
    setLocalImportEmergencyStop(database!, false);

    try {
      const closedRun = createImportRunId();
      const closed = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(closedRun, CLUB_A, "LOCAL18AUTH-CLOSED-001"),
      });
      assert.equal(closed.code, "club_not_authorized");
      assert.equal(count(`select count(*)::text from public.member_import_runs where run_id = '${closedRun}'`), "0");

      setLocalClubImportGrant(database!, CLUB_A, true);
      setLocalImportEmergencyStop(database!, true);
      const stoppedRun = createImportRunId();
      const stopped = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(stoppedRun, CLUB_A, "LOCAL18AUTH-STOP-001"),
      });
      assert.equal(stopped.code, "database_emergency_stop");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-STOP-001'"), "0");
      setLocalImportEmergencyStop(database!, false);

      const xlsx = await workbook();
      const preview = await planLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-auth.xlsx",
        actor: actorA,
      });
      assert.equal(preview.eligibleCount, 3);
      if (preview.payloads == null || preview.fingerprint == null) {
        throw new Error("expected xlsx payloads");
      }
      const live = await executeLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-auth.xlsx",
        actor: actorA,
        confirmationFingerprint: preview.fingerprint,
        runId: preview.payloads.p_run_id,
      });
      assert.equal(live.persisted, true, JSON.stringify(live.rpcResult));
      assert.equal(memberField("LOCAL18AUTH-XLSX-003", "email"), "");
      assert.equal(memberField("LOCAL18AUTH-XLSX-001", "date_of_birth"), "2014-03-15");
      assert.equal(memberField("LOCAL18AUTH-XLSX-001", "club_id"), CLUB_A);
      assert.equal(ledgerStatus(live.runId!), "completed");
      assert.equal(readLocalImportGate(database!), false);

      const replay = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: preview.payloads,
      });
      assert.equal(replay.idempotent_replay, true);
      assert.equal(count("select count(*)::text from public.members where external_code like 'LOCAL18AUTH-XLSX-%'"), "3");

      const csv = Buffer.from(
        "Sifra;Datum rođenja;Prezime;Ime;E-mail\nLOCAL18AUTH-CSV-001;02.02.2013;Babic;Petra;local18auth-petra@example.test\n",
        "utf8"
      );
      const csvPreview = await planLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-auth.csv",
        actor: actorA,
      });
      const csvLive = await executeLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-auth.csv",
        actor: actorA,
        confirmationFingerprint: csvPreview.fingerprint,
      });
      assert.equal(csvLive.persisted, true, JSON.stringify(csvLive.rpcResult));
      assert.equal(memberField("LOCAL18AUTH-CSV-001", "first_name"), "Petra");

      const duplicate = await executeLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-auth.xlsx",
        actor: actorA,
        confirmationFingerprint: preview.fingerprint,
      });
      assert.equal(duplicate.rpcCalled, false);
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-XLSX-001'"), "1");

      const forged = sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-FORGED-001");
      forged.p_rows[0] = { ...forged.p_rows[0], club_id: CLUB_B };
      const forgedResult = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: forged,
      });
      assert.equal(forgedResult.code, "completed");
      assert.equal(memberField("LOCAL18AUTH-FORGED-001", "club_id"), CLUB_A);

      const otherFingerprint = sampleArgs(createImportRunId(), CLUB_B, "LOCAL18AUTH-OTHER-001");
      const other = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: otherFingerprint,
      });
      assert.equal(other.code, "fingerprint_mismatch");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-OTHER-001'"), "0");

      const coach = callLocalImportRpc({
        database: database!,
        userId: COACH_A,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-COACH-001"),
      });
      assert.equal(coach.code, "forbidden");

      const anonymous = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        anonymous: true,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-ANON-001"),
      });
      assert.equal(anonymous.code, "unauthenticated");

      const serviceRole = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        jwtRole: "service_role",
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-SERVICE-001"),
      });
      assert.equal(serviceRole.code, "service_role_forbidden");
      const claimsRole = JSON.parse(
        queryLocalImport(
          database!,
          `select public.import_members_batch('${createImportRunId()}'::uuid, '[]'::jsonb, '${"ab".repeat(32)}')::text from (select set_config('request.jwt.claim.sub', '${MANAGER_A}', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', '{"role":"service_role"}', true)) as session`
        )
      ) as { code?: string };
      assert.equal(claimsRole.code, "service_role_forbidden");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-SERVICE-001'"), "0");

      const stale = sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-STALE-001");
      stale.p_payload_fingerprint = "a".repeat(64);
      const staleResult = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: stale,
      });
      assert.equal(staleResult.code, "fingerprint_mismatch");

      const malformedRun = createImportRunId();
      const malformed = sampleArgs(malformedRun, CLUB_A, "LOCAL18AUTH-BAD-001");
      malformed.p_rows[0] = { ...malformed.p_rows[0], first_name: "" };
      malformed.p_payload_fingerprint = buildImportMembersBatchRpcArgs({
        runId: malformedRun,
        clubId: CLUB_A,
        items: [
          {
            rowNumber: 2,
            payload: payload("LOCAL18AUTH-BAD-001", ""),
          },
        ],
      }).p_payload_fingerprint;
      const malformedResult = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: malformed,
      });
      assert.equal(malformedResult.code, "failed");
      assert.equal(malformedResult.imported_count, 0);
      assert.equal(ledgerStatus(malformedRun), "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-BAD-001'"), "0");

      const collisionRun = createImportRunId();
      const collision = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(collisionRun, CLUB_A, "LOCAL18AUTH-XLSX-001", "LOCAL18AUTH-ATOMIC-001"),
      });
      assert.equal(collision.code, "failed");
      assert.equal(collision.imported_count, 0);
      assert.equal(ledgerStatus(collisionRun), "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-ATOMIC-001'"), "0");

      const emailRun = createImportRunId();
      const emailInsert = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(emailRun, CLUB_A, [
          rowPayload("LOCAL18AUTH-EMAIL-001", { email: "local18auth-case@example.test" }),
        ]),
      });
      assert.equal(emailInsert.code, "completed");
      assert.equal(memberField("LOCAL18AUTH-EMAIL-001", "email"), "local18auth-case@example.test");
      const emailExact = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(createImportRunId(), CLUB_A, [
          rowPayload("LOCAL18AUTH-EMAIL-DUP-001", { email: "local18auth-case@example.test" }),
        ]),
      });
      assert.equal(emailExact.code, "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-EMAIL-DUP-001'"), "0");
      const emailCase = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(createImportRunId(), CLUB_A, [
          rowPayload("LOCAL18AUTH-EMAIL-CASE-001", { email: "LOCAL18AUTH-CASE@example.test" }),
        ]),
      });
      assert.equal(emailCase.code, "failed");
      assert.equal(count("select count(*)::text from public.members where lower(email) = 'local18auth-case@example.test'"), "1");
      const emptyEmail = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(createImportRunId(), CLUB_A, [
          rowPayload("LOCAL18AUTH-EMPTY-001", { email: "" }),
        ]),
      });
      assert.equal(emptyEmail.code, "completed");
      assert.equal(memberField("LOCAL18AUTH-EMPTY-001", "email"), "");
      const nullEmail = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(createImportRunId(), CLUB_A, [
          rowPayload("LOCAL18AUTH-NULL-001", { email: null }),
        ]),
      });
      assert.equal(nullEmail.code, "completed");
      const family = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(createImportRunId(), CLUB_A, [
          rowPayload("LOCAL18AUTH-FAM-001", {
            email: "local18auth-fam-a@example.test",
            family_contact_email: "local18auth-family@example.test",
          }),
          rowPayload("LOCAL18AUTH-FAM-002", {
            email: "local18auth-fam-b@example.test",
            family_contact_email: "LOCAL18AUTH-FAMILY@example.test",
          }),
        ]),
      });
      assert.equal(family.code, "completed", JSON.stringify(family));
      assert.equal(memberField("LOCAL18AUTH-FAM-001", "family_contact_email"), "local18auth-family@example.test");
      assert.equal(memberField("LOCAL18AUTH-FAM-002", "family_contact_email"), "local18auth-family@example.test");
      const badDateRun = createImportRunId();
      const badDate = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: argsFor(badDateRun, CLUB_A, [
          rowPayload("LOCAL18AUTH-DATE-001", { date_of_birth: "not-a-date" }),
        ]),
      });
      assert.equal(badDate.code, "failed");
      assert.equal(badDate.imported_count, 0);
      assert.equal(ledgerStatus(badDateRun), "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-DATE-001'"), "0");
      const oversized = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: {
          p_run_id: createImportRunId(),
          p_rows: Array.from({ length: 501 }, (_, index) => ({
            row_number: index + 2,
            first_name: "Cap",
            last_name: "Row",
            external_code: `LOCAL18AUTH-CAP-${index}`,
          })),
          p_payload_fingerprint: "b".repeat(64),
        },
      });
      assert.equal(oversized.code, "row_cap_exceeded");
      assert.equal(count("select count(*)::text from public.members where external_code like 'LOCAL18AUTH-CAP-%'"), "0");
      assert.throws(() =>
        callLocalImportRpc({
          database: database!,
          userId: MANAGER_A,
          args: {
            p_run_id: createImportRunId(),
            p_rows: [
              {
                row_number: "nope",
                first_name: "Bad",
                last_name: "Row",
                external_code: "LOCAL18AUTH-ROWNUM-001",
              },
            ],
            p_payload_fingerprint: "c".repeat(64),
          },
        })
      );
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-ROWNUM-001'"), "0");

      setLocalClubImportGrant(database!, CLUB_B, true);
      const clubB = await executeLocalGeneralImport({
        database: database!,
        file: Buffer.from(
          "Sifra;Prezime;Ime\nLOCAL18AUTH-CLUBB-001;Ivic;Luka\n",
          "utf8"
        ),
        filename: "club-b.csv",
        actor: { userId: MANAGER_B, requestedClubId: CLUB_B },
        confirmationFingerprint: (
          await planLocalGeneralImport({
            database: database!,
            file: Buffer.from("Sifra;Prezime;Ime\nLOCAL18AUTH-CLUBB-001;Ivic;Luka\n", "utf8"),
            filename: "club-b.csv",
            actor: { userId: MANAGER_B, requestedClubId: CLUB_B },
          })
        ).fingerprint,
      });
      assert.equal(clubB.persisted, true, JSON.stringify(clubB.rpcResult));
      assert.equal(memberField("LOCAL18AUTH-CLUBB-001", "club_id"), CLUB_B);
      const otherClubEmail = callLocalImportRpc({
        database: database!,
        userId: MANAGER_B,
        args: argsFor(createImportRunId(), CLUB_B, [
          rowPayload("LOCAL18AUTH-EMAIL-CLUBB-001", {
            email: "local18auth-case@example.test",
            club_id: CLUB_B,
          }),
        ]),
      });
      assert.equal(otherClubEmail.code, "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-EMAIL-CLUBB-001'"), "0");

      const cross = await executeLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-auth.csv",
        actor: { userId: MANAGER_A, requestedClubId: CLUB_B },
        confirmationFingerprint: csvPreview.fingerprint,
      });
      assert.equal(cross.code, "unauthorized_club");
      assert.equal(cross.rpcCalled, false);

      setLocalClubImportGrant(database!, CLUB_A, false);
      setLocalImportGate(database!, true);
      const legacy = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-LEGACY-001"),
      });
      assert.equal(legacy.code, "completed");
      setLocalImportGate(database!, false);
      setLocalImportEmergencyStop(database!, true);
      const emergencyLegacy = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(createImportRunId(), CLUB_A, "LOCAL18AUTH-LEGACY-STOP-001"),
      });
      assert.equal(emergencyLegacy.code, "database_emergency_stop");
      setLocalImportEmergencyStop(database!, false);
      setLocalClubImportGrant(database!, CLUB_A, true);

      const concurrentRun = createImportRunId();
      const concurrentArgs = sampleArgs(concurrentRun, CLUB_A, "LOCAL18AUTH-CONC-001");
      const [first, second] = await Promise.all([
        callRpcProcess(concurrentArgs),
        callRpcProcess(concurrentArgs),
      ]);
      const codes = [first.code, second.code].sort();
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18AUTH-CONC-001'"), "1");
      assert.ok(
        codes.includes("completed") || codes.includes("idempotent_replay"),
        JSON.stringify(codes)
      );

      const grantees = count(
        "select coalesce(string_agg(grantee, ',' order by grantee), '') from information_schema.routine_privileges where routine_schema = 'public' and routine_name = 'import_members_batch' and privilege_type = 'EXECUTE'"
      );
      assert.equal(grantees.includes("authenticated"), true, grantees);
      assert.equal(grantees.includes("service_role"), false, grantees);
      assert.equal(grantees.includes("anon"), false, grantees);
      assert.equal(/\bPUBLIC\b/.test(grantees), false, grantees);
      const definer = count(
        "select p.prosecdef::text || '|' || coalesce(array_to_string(p.proconfig, ','), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'import_members_batch'"
      );
      assert.equal(definer, 'true|search_path=""');
      const rls = count(
        "select string_agg(c.relname || ':' || c.relrowsecurity::text, ',' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relname in ('member_import_settings', 'member_import_club_grants', 'member_import_auth_audit')"
      );
      assert.equal(
        rls,
        "member_import_auth_audit:true,member_import_club_grants:true,member_import_settings:true"
      );

      const afterExisting = count(
        `select md5(coalesce(string_agg(id::text || '|' || coalesce(external_code,'') || '|' || first_name || '|' || last_name || '|' || coalesce(email,'') || '|' || coalesce(date_of_birth::text,'') || '|' || club_id::text || '|' || active::text, ',' order by id), '')) from public.members where external_code is null or external_code not like 'LOCAL18AUTH-%'`
      );
      assert.equal(afterExisting, beforeExisting);
      assert.equal(count("select count(*)::text from public.members where external_code like 'LOCAL18AUTH-%'"), "13");
      assert.equal(Number(count("select count(*)::text from public.members")), Number(beforeMembers) + 13);
      assert.ok(Number(count("select count(*)::text from private.member_import_auth_audit")) > 0);
    } finally {
      setLocalClubImportGrant(database!, CLUB_A, false);
      setLocalClubImportGrant(database!, CLUB_B, false);
      setLocalImportEmergencyStop(database!, true);
      setLocalImportGate(database!, false);
      assert.equal(readLocalImportGate(database!), false);
      assert.equal(count("select emergency_stop::text from private.member_import_settings"), "true");
      assert.equal(count("select count(*)::text from private.member_import_club_grants where enabled"), "0");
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
  return count(`select status from public.member_import_runs where run_id = '${runId}'`);
}

function rowPayload(
  code: string,
  overrides: Partial<ImportMemberPersistPayloadWithContact> = {}
): ImportMemberPersistPayloadWithContact {
  const email = overrides.email === undefined ? null : overrides.email;
  return {
    ...payload(code, overrides.first_name ?? "Test"),
    ...overrides,
    external_code: code,
    email,
    email_disposition: email ? "member_email" : "none",
  };
}

function argsFor(
  runId: string,
  clubId: string,
  rows: ImportMemberPersistPayloadWithContact[]
) {
  return buildImportMembersBatchRpcArgs({
    runId,
    clubId,
    items: rows.map((row, index) => ({
      rowNumber: index + 2,
      payload: { ...row, club_id: clubId },
    })),
  });
}

function payload(code: string, firstName: string): ImportMemberPersistPayloadWithContact {
  return {
    club_id: CLUB_A,
    first_name: firstName,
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

function sampleArgs(runId: string, clubId: string, ...codes: string[]) {
  const items = codes.map((code, index) => ({
    rowNumber: index + 2,
    payload: {
      ...payload(code, "Test"),
      club_id: clubId,
    },
  }));
  return buildImportMembersBatchRpcArgs({
    runId,
    clubId,
    items,
  });
}

function callRpcProcess(args: {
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
        LOCAL_CLUB_AUTH_DATABASE,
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

async function workbook(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Clanovi");
  sheet.addRow(["Prezime", "Ime", "Sifra", "E-mail", "Datum rođenja"]);
  sheet.addRow(["Horvat", "Ana", "LOCAL18AUTH-XLSX-001", "local18auth-ana@example.test", "15.03.2014"]);
  sheet.addRow(["Kovac", "Marko", "LOCAL18AUTH-XLSX-002", "local18auth-marko@example.test", ""]);
  sheet.addRow(["Novak", "Iva", "LOCAL18AUTH-XLSX-003", "", ""]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
