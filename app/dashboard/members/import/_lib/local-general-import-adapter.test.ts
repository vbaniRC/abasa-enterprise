import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ExcelJS from "exceljs";

import {
  assertLocalImportDatabase,
  callLocalImportRpc,
  executeLocalGeneralImport,
  LOCAL_GENERAL_IMPORT_DATABASE,
  planLocalGeneralImport,
  queryLocalImport,
  readLocalImportGate,
  setLocalImportGate,
} from "./local-general-import-adapter";
import {
  buildImportMembersBatchRpcArgs,
  type ImportMemberPersistPayloadWithContact,
} from "./persist-members";
import { createImportRunId } from "./idempotency";

const CLUB_A = "11111111-1111-1111-1111-111111111111";
const CLUB_B = "22222222-2222-2222-2222-222222222222";
const MANAGER_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const COACH_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const MANAGER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";

const database = process.env.LOCAL_IMPORT_TEST_DATABASE;

test("the local adapter is not wired into production import code", () => {
  const files = [
    "app/dashboard/members/import/_lib/import-actions.ts",
    "app/dashboard/members/import/_components/ImportWizard.tsx",
    "app/dashboard/members/import/_lib/production-live-authorization.ts",
    "app/dashboard/members/import/_lib/execute.ts",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(source.includes("local-general-import-adapter"), false);
    assert.equal(source.includes("LOCAL_GENERAL_IMPORT_DATABASE"), false);
  }
  const adapter = readFileSync(
    "app/dashboard/members/import/_lib/local-general-import-adapter.ts",
    "utf8"
  );
  assert.equal(adapter.includes("env\",\n      \"-i\""), true);
  assert.equal(adapter.includes('"-f"'), true);
  assert.equal(adapter.includes('"-c"'), false);
  assert.equal(adapter.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
  assert.equal(adapter.includes("NEXT_PUBLIC_SUPABASE_URL"), false);
  assert.equal(adapter.includes("VERCEL_ENV"), false);
  assert.throws(() => assertLocalImportDatabase("abasa_import_1_6_ci"), /temporary local test database/);
  assert.throws(() => assertLocalImportDatabase("grvomwpejsgokxcandkr"), /temporary local test database/);
  assert.equal(LOCAL_GENERAL_IMPORT_DATABASE, "abasa_import_1_8_live");
});

test(
  "general import persists on the temporary local database",
  { skip: database == null },
  async () => {
    assert.equal(database, LOCAL_GENERAL_IMPORT_DATABASE);
    const actorA = { userId: MANAGER_A, requestedClubId: CLUB_A };
    const beforeMembers = count("select count(*)::text from public.members");
    const beforeLedger = count("select count(*)::text from public.member_import_runs");
    const beforeExisting = count(
      "select md5(coalesce(string_agg(id::text || '|' || coalesce(external_code,'') || '|' || first_name || '|' || last_name || '|' || coalesce(email,'') || '|' || club_id::text, ',' order by id), '')) from public.members"
    );
    assert.equal(readLocalImportGate(database!), false);
    const wide = "a".repeat(150_000);
    assert.equal(count(`select length('${wide}')::text`), "150000");

    try {
      const closedRun = createImportRunId();
      const closed = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(closedRun, "LOCAL18-CLOSED-001"),
      });
      assert.equal(closed.code, "writes_disabled");
      assert.equal(count(`select count(*)::text from public.member_import_runs where run_id = '${closedRun}'`), "0");

      setLocalImportGate(database!, true);

      const xlsx = await workbook();
      const preview = await planLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-18.xlsx",
        actor: actorA,
      });
      assert.equal(preview.eligibleCount, 3);
      assert.equal(preview.blockedCount, 0);
      assert.ok(preview.fingerprint);
      if (preview.payloads == null) throw new Error("expected xlsx payloads");

      const stale = await executeLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-18.xlsx",
        actor: actorA,
        confirmationFingerprint: "0".repeat(64),
      });
      assert.equal(stale.code, "stale_plan");
      assert.equal(stale.rpcCalled, false);

      const live = await executeLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-18.xlsx",
        actor: actorA,
        confirmationFingerprint: preview.fingerprint,
        runId: preview.payloads.p_run_id,
      });
      assert.equal(live.persisted, true, JSON.stringify(live.rpcResult));
      assert.equal(live.rpcResult?.imported_count, 3);
      assert.equal(memberField("LOCAL18-XLSX-003", "email"), "");
      assert.equal(memberField("LOCAL18-XLSX-001", "email"), "local18-ana@example.test");
      assert.equal(memberField("LOCAL18-XLSX-001", "date_of_birth"), "2014-03-15");
      assert.equal(memberField("LOCAL18-XLSX-001", "club_id"), CLUB_A);
      assert.equal(ledgerStatus(live.runId!), "completed");

      const replay = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: preview.payloads,
      });
      assert.equal(replay.idempotent_replay, true);
      assert.equal(count("select count(*)::text from public.members where external_code like 'LOCAL18-XLSX-%'"), "3");

      const csv = Buffer.from(
        "Sifra;Datum rođenja;Prezime;Ime;E-mail\nLOCAL18-CSV-001;02.02.2013;Babic;Petra;local18-petra@example.test\n",
        "utf8"
      );
      const csvPreview = await planLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-18.csv",
        actor: actorA,
      });
      const csvLive = await executeLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-18.csv",
        actor: actorA,
        confirmationFingerprint: csvPreview.fingerprint,
      });
      assert.equal(csvLive.persisted, true, JSON.stringify(csvLive.rpcResult));
      assert.equal(memberField("LOCAL18-CSV-001", "first_name"), "Petra");
      assert.equal(memberField("LOCAL18-CSV-001", "date_of_birth"), "2013-02-02");

      const duplicatePlan = await planLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-18.xlsx",
        actor: actorA,
      });
      assert.equal(duplicatePlan.eligibleCount, 0);
      assert.equal(duplicatePlan.rows.length, 0);
      const duplicate = await executeLocalGeneralImport({
        database: database!,
        file: xlsx,
        filename: "local-18.xlsx",
        actor: actorA,
        confirmationFingerprint: preview.fingerprint,
      });
      assert.equal(duplicate.rpcCalled, false);
      assert.equal(duplicate.code, "nothing_to_import");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18-XLSX-001'"), "1");

      const collisionRun = createImportRunId();
      const collision = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: sampleArgs(collisionRun, "LOCAL18-XLSX-001", "LOCAL18-ATOMIC-001"),
      });
      assert.equal(collision.code, "unique_violation");
      assert.equal(collision.imported_count, 0);
      assert.equal(ledgerStatus(collisionRun), "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18-ATOMIC-001'"), "0");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18-XLSX-001'"), "1");

      const malformedRun = createImportRunId();
      const malformedArgs = sampleArgs(malformedRun, "LOCAL18-MALFORMED-001");
      malformedArgs.p_rows[0] = { ...malformedArgs.p_rows[0], first_name: "" };
      malformedArgs.p_payload_fingerprint = buildImportMembersBatchRpcArgs({
        runId: malformedRun,
        clubId: CLUB_A,
        items: [
          {
            rowNumber: 2,
            payload: {
              club_id: CLUB_A,
              first_name: "",
              last_name: "Row",
              email: null,
              family_contact_email: null,
              phone: null,
              date_of_birth: null,
              external_code: "LOCAL18-MALFORMED-001",
              oib: null,
              gender: null,
              address: null,
              active: true,
              email_disposition: "none",
            },
          },
        ],
      }).p_payload_fingerprint;
      const malformed = callLocalImportRpc({
        database: database!,
        userId: MANAGER_A,
        args: malformedArgs,
      });
      assert.equal(malformed.code, "invalid_input");
      assert.equal(malformed.imported_count, 0);
      assert.equal(ledgerStatus(malformedRun), "failed");
      assert.equal(count("select count(*)::text from public.members where external_code = 'LOCAL18-MALFORMED-001'"), "0");

      const otherClub = await executeLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-18.csv",
        actor: { userId: MANAGER_A, requestedClubId: CLUB_B },
        confirmationFingerprint: csvPreview.fingerprint,
      });
      assert.equal(otherClub.code, "unauthorized_club");
      assert.equal(otherClub.rpcCalled, false);
      assert.equal(count(`select count(*)::text from public.members where club_id = '${CLUB_B}' and external_code like 'LOCAL18-%'`), "0");

      const coach = await executeLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-18.csv",
        actor: { userId: COACH_A, requestedClubId: CLUB_A },
        confirmationFingerprint: csvPreview.fingerprint,
      });
      assert.equal(coach.code, "forbidden");
      assert.equal(coach.rpcCalled, false);

      const clubB = await executeLocalGeneralImport({
        database: database!,
        file: csv,
        filename: "local-18.csv",
        actor: { userId: MANAGER_B, requestedClubId: CLUB_B },
        confirmationFingerprint: null,
      });
      assert.equal(clubB.rpcCalled, false);
      assert.notEqual(clubB.code, "completed");

      const invalid = Buffer.from("Biljeska,Boja\nhello,blue\n", "utf8");
      const invalidPlan = await planLocalGeneralImport({
        database: database!,
        file: invalid,
        filename: "invalid.csv",
        actor: actorA,
      });
      assert.equal(invalidPlan.eligibleCount, 0);
      const invalidLive = await executeLocalGeneralImport({
        database: database!,
        file: invalid,
        filename: "invalid.csv",
        actor: actorA,
        confirmationFingerprint: invalidPlan.fingerprint,
      });
      assert.equal(invalidLive.rpcCalled, false);
      assert.equal(invalidLive.code, "nothing_to_import");

      const afterExisting = count(
        `select md5(coalesce(string_agg(id::text || '|' || coalesce(external_code,'') || '|' || first_name || '|' || last_name || '|' || coalesce(email,'') || '|' || club_id::text, ',' order by id), '')) from public.members where external_code is null or external_code not like 'LOCAL18-%'`
      );
      assert.equal(afterExisting, beforeExisting);
      assert.equal(count("select count(*)::text from public.members where external_code like 'LOCAL18-%'"), "4");
      assert.equal(
        Number(count("select count(*)::text from public.members")),
        Number(beforeMembers) + 4
      );
      assert.ok(Number(count("select count(*)::text from public.member_import_runs")) > Number(beforeLedger));
    } finally {
      setLocalImportGate(database!, false);
      assert.equal(readLocalImportGate(database!), false);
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

function sampleArgs(runId: string, ...codes: string[]) {
  const items = codes.map((code, index) => ({
    rowNumber: index + 2,
    payload: {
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
    } satisfies ImportMemberPersistPayloadWithContact,
  }));
  return buildImportMembersBatchRpcArgs({
    runId,
    clubId: CLUB_A,
    items,
  });
}

async function workbook(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Clanovi");
  sheet.addRow(["Prezime", "Ime", "Sifra", "E-mail", "Datum rođenja"]);
  sheet.addRow(["Horvat", "Ana", "LOCAL18-XLSX-001", "local18-ana@example.test", "15.03.2014"]);
  sheet.addRow(["Kovac", "Marko", "LOCAL18-XLSX-002", "local18-marko@example.test", ""]);
  sheet.addRow(["Novak", "Iva", "LOCAL18-XLSX-003", "", ""]);
  const raw = await book.xlsx.writeBuffer();
  return Buffer.from(raw);
}
