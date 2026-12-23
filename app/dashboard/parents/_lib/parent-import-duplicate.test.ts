/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-import-duplicate.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { reliableParentPhoneKey } from "./parent-input";
import {
  buildParentImportWrites,
  canonicalParentImportKey,
  planParentImportRows,
  summarizeParentImportWrites,
  type ParentImportRowInput,
} from "./parent-import-plan";

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    console.log(`PASS ${label}`);
  });
}

const children = [
  {
    id: 1,
    firstName: "Ana",
    lastName: "Horvat",
    email: null,
    externalCode: "1001",
    oib: null,
  },
  {
    id: 2,
    firstName: "Ivan",
    lastName: "Kovač",
    email: null,
    externalCode: "1002",
    oib: null,
  },
];

const parents = [
  {
    id: 10,
    firstName: "Iva",
    lastName: "Horvat",
    email: "iva@example.com",
    phone: "0911111111",
  },
  {
    id: 11,
    firstName: "Iva",
    lastName: "Horvat",
    email: "IVA@example.com",
    phone: "0922222222",
  },
];

function mappedRow(overrides: Partial<ParentImportRowInput> = {}): ParentImportRowInput {
  return {
    rowNumber: 2,
    childFirstName: "Ana",
    childLastName: "Horvat",
    childFullName: "Horvat Ana",
    childEmail: "",
    childPhone: "",
    childExternalCode: "1001",
    childOib: "",
    parent1FullName: "Horvat Nova",
    parent1SurnameFirst: true,
    parent1Email: "",
    parent1Phone: "",
    parent1Relationship: "",
    parent2FullName: "",
    parent2SurnameFirst: false,
    parent2Email: "",
    parent2Phone: "",
    parent2Relationship: "",
    ...overrides,
  };
}

const confirmedName = {
  action: "create" as const,
  firstName: "Nova",
  lastName: "Horvat",
  nameConfirmed: true,
};

async function main() {
  await pass("same email finds the existing club parent and blocks create", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1Email: "  IVA@example.com " })],
      children,
      [parents[0]!]
    );
    const slot = preview.rows[0]?.parents[0];
    assert.equal(slot?.identityKind, "existing");
    assert.equal(slot?.emailMatches[0]?.id, 10);
    const blocked = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: confirmedName }],
      []
    );
    assert.equal(blocked.ok, false);
    const linked = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 } }],
      []
    );
    assert.equal(linked.ok, true);
  });

  await pass("same email with different names is an identity conflict", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Kovač Petra", parent1Email: "iva@example.com" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.parents[0].identityKind, "identity_conflict");
    assert.match(preview.rows[0]?.conflicts.join(" ") ?? "", /more than one existing parent email/);
    const blocked = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: { ...confirmedName, firstName: "Petra", lastName: "Kovač" } }],
      []
    );
    assert.equal(blocked.ok, false);
  });

  await pass("same reliable phone shows a possible duplicate and blocks automatic create", () => {
    assert.equal(reliableParentPhoneKey("091 111 1111"), reliableParentPhoneKey("+385 91 111 1111"));
    const preview = planParentImportRows(
      [mappedRow({ parent1Phone: "+385 91 111 1111" })],
      children,
      [parents[0]!]
    );
    assert.equal(preview.rows[0]?.parents[0].identityKind, "possible_duplicate");
    const blocked = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: confirmedName }],
      []
    );
    assert.equal(blocked.ok, false);
  });

  await pass("same phone can stay a different person after manager confirmation", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Kovač Petra", parent1Phone: "0911111111" })],
      children,
      [parents[0]!]
    );
    const planned = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: {
          action: "create",
          firstName: "Petra",
          lastName: "Kovač",
          nameConfirmed: true,
          sharedContactConfirmed: true,
        },
      }],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "create_and_link");
    }
  });

  await pass("a shared family phone does not merge two parents", () => {
    const preview = planParentImportRows(
      [
        mappedRow({
          rowNumber: 2,
          parent1FullName: "Horvat Iva",
          parent1Phone: "0913333333",
        }),
        mappedRow({
          rowNumber: 3,
          childExternalCode: "1002",
          childFirstName: "Ivan",
          childLastName: "Kovač",
          parent1FullName: "Horvat Marko",
          parent1Phone: "0913333333",
        }),
      ],
      children,
      []
    );
    assert.match(preview.rows[1]?.conflicts.join(" ") ?? "", /repeats a phone/);
    const merged = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "create", firstName: "Iva", lastName: "Horvat", nameConfirmed: true } },
        { rowNumber: 3, memberId: 2, parent1: { action: "create", firstName: "Marko", lastName: "Horvat", nameConfirmed: true } },
      ],
      []
    );
    assert.equal(merged.ok, false);
    const separate = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "create", firstName: "Iva", lastName: "Horvat", nameConfirmed: true } },
        {
          rowNumber: 3,
          memberId: 2,
          parent1: {
            action: "create",
            firstName: "Marko",
            lastName: "Horvat",
            nameConfirmed: true,
            sharedContactConfirmed: true,
          },
        },
      ],
      []
    );
    assert.equal(separate.ok, true);
    if (separate.ok) {
      assert.equal(separate.writes.filter((write) => write.kind === "create_and_link").length, 2);
    }
  });

  await pass("one confirmed parent can link to a second child", () => {
    const preview = planParentImportRows(
      [
        mappedRow({ rowNumber: 2, parent1Email: "nova@example.com" }),
        mappedRow({
          rowNumber: 3,
          childExternalCode: "1002",
          childFirstName: "Ivan",
          childLastName: "Kovač",
          parent1Email: "nova@example.com",
        }),
      ],
      children,
      []
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: confirmedName },
        { rowNumber: 3, memberId: 2, parent1: { action: "reuse", fromRow: 2, fromSlot: 1 } },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "create_and_link");
      assert.equal(planned.writes[1]?.kind, "link_batch");
      assert.equal(summarizeParentImportWrites(planned.writes).reusedParents, 1);
    }
  });

  await pass("a duplicate email inside one workbook is not merged automatically", () => {
    const preview = planParentImportRows(
      [
        mappedRow({ rowNumber: 2, parent1FullName: "Horvat Iva", parent1Email: "same@example.com" }),
        mappedRow({
          rowNumber: 3,
          childExternalCode: "1002",
          parent1FullName: "Kovač Petra",
          parent1Email: "same@example.com",
        }),
      ],
      children,
      []
    );
    assert.equal(preview.rows[1]?.parents[0].earlierRows[0]?.rowNumber, 2);
    assert.match(preview.rows[1]?.conflicts.join(" ") ?? "", /repeats an email/);
    const blocked = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "create", firstName: "Iva", lastName: "Horvat", nameConfirmed: true } },
        { rowNumber: 3, memberId: 2, parent1: { action: "create", firstName: "Petra", lastName: "Kovač", nameConfirmed: true } },
      ],
      []
    );
    assert.equal(blocked.ok, false);
  });

  await pass("an existing parent from the same club can be linked", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1Email: "iva@example.com" })],
      children,
      [parents[0]!]
    );
    assert.equal(preview.existingParentCandidates, 1);
    const planned = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 } }],
      []
    );
    assert.equal(planned.ok, true);
  });

  await pass("parents from another club are not offered", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1Email: "other-club@example.com" })],
      children,
      [parents[0]!]
    );
    assert.equal(preview.rows[0]?.parents[0].existingCandidates.length, 0);
    const actions = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    assert.match(actions, /\.eq\("club_id", clubId\)/);
  });

  await pass("concurrent imports are serialized in the prepared migration", () => {
    const migration = readFileSync(
      resolve("supabase/migrations/20261223160000_parents_import_duplicate_guard_v1.sql"),
      "utf8"
    );
    assert.match(migration, /PREPARED ONLY/);
    assert.match(migration, /pg_advisory_xact_lock/);
    assert.match(migration, /parent import identity conflict/);
    assert.doesNotMatch(migration, /unique index[\s\S]*parents/);
    assert.doesNotMatch(migration, /USING \(true\)/);
  });

  await pass("a repeated confirm keeps one idempotency key", () => {
    const rows = [mappedRow({ parent1Email: "nova@example.com" })];
    const resolutions = [{ rowNumber: 2, memberId: 1, parent1: confirmedName }];
    assert.equal(
      canonicalParentImportKey("club-a", rows, resolutions),
      canonicalParentImportKey("club-a", rows, resolutions)
    );
    const migration = readFileSync(
      resolve("supabase/migrations/20261223110000_parents_guardians_v1.sql"),
      "utf8"
    );
    assert.match(migration, /unique \(club_id, idempotency_key\)/);
    assert.match(migration, /replayed/);
  });

  await pass("a parent created after preview blocks the stale create", () => {
    const rows = [mappedRow({ parent1Email: "later@example.com" })];
    const preview = planParentImportRows(rows, children, []);
    assert.equal(preview.rows[0]?.parents[0].identityKind, "new");
    const changed = planParentImportRows(rows, children, [
      {
        id: 44,
        firstName: "Nova",
        lastName: "Horvat",
        email: "later@example.com",
        phone: null,
      },
    ]);
    const blocked = buildParentImportWrites(
      changed,
      [{ rowNumber: 2, memberId: 1, parent1: confirmedName }],
      []
    );
    assert.equal(blocked.ok, false);
  });

  await pass("a failed import transaction rolls back in the prepared function", () => {
    const migration = readFileSync(
      resolve("supabase/migrations/20261223160000_parents_import_duplicate_guard_v1.sql"),
      "utf8"
    );
    assert.match(migration, /raise exception 'parent import identity conflict'/);
    assert.match(migration, /Rollback\. Commented only/);
    const confirm = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    const confirmStart = confirm.indexOf("export async function confirmParentImport");
    const confirmBody = confirm.slice(confirmStart);
    assert.match(confirmBody, /loadClubScope/);
    assert.match(confirmBody, /apply_parent_import_batch/);
    assert.match(confirmBody, /Nothing was saved/);
  });

  await pass("a closed write gate blocks confirm", () => {
    const source = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    const confirmStart = source.indexOf("export async function confirmParentImport");
    const confirmBody = source.slice(confirmStart);
    const gateAt = confirmBody.indexOf("readParentManagementWritesEnabled");
    const rpcAt = confirmBody.indexOf("apply_parent_import_batch");
    assert.ok(gateAt >= 0 && rpcAt > gateAt);
    assert.match(confirmBody, /decideParentMutation/);
  });

  await pass("dry run stays read-only and uses the confirm planner", () => {
    const source = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    const dryStart = source.indexOf("export async function dryRunParentImport");
    const confirmStart = source.indexOf("export async function confirmParentImport");
    const dryBody = source.slice(dryStart, confirmStart);
    assert.match(dryBody, /buildParentImportWrites/);
    assert.match(dryBody, /summarizeParentImportWrites/);
    assert.doesNotMatch(dryBody, /\.insert\(|\.update\(|\.delete\(|\.rpc\(/);
  });

  await pass("same-row shared phone needs identity confirmation before both parents are created", () => {
    const preview = planParentImportRows(
      [
        mappedRow({
          parent1FullName: "Horvat Iva",
          parent1Phone: "0914444444",
          parent2FullName: "Horvat Marko",
          parent2Phone: "0914444444",
          parent2Relationship: "Father",
        }),
      ],
      children,
      []
    );
    assert.match(preview.rows[0]?.conflicts.join(" ") ?? "", /repeats a phone/);
    const blocked = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: { action: "create", firstName: "Iva", lastName: "Horvat", nameConfirmed: true },
        parent2: { action: "create", firstName: "Marko", lastName: "Horvat", nameConfirmed: true },
      }],
      []
    );
    assert.equal(blocked.ok, false);
    const separate = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: { action: "create", firstName: "Iva", lastName: "Horvat", nameConfirmed: true },
        parent2: {
          action: "create",
          firstName: "Marko",
          lastName: "Horvat",
          nameConfirmed: true,
          sharedContactConfirmed: true,
        },
      }],
      []
    );
    assert.equal(separate.ok, true);
  });

  await pass("a skipped earlier email does not block a later create", () => {
    const preview = planParentImportRows(
      [
        mappedRow({ rowNumber: 2, parent1Email: "later-create@example.com" }),
        mappedRow({
          rowNumber: 3,
          childExternalCode: "1002",
          childFirstName: "Ivan",
          childLastName: "Kovač",
          parent1Email: "later-create@example.com",
        }),
      ],
      children,
      []
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, skipRow: true },
        { rowNumber: 3, memberId: 2, parent1: confirmedName },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes.some((write) => write.kind === "create_and_link"), true);
    }
  });

  await pass("Croatian trunk zero after the country code matches the national mobile", () => {
    assert.equal(
      reliableParentPhoneKey("+385 091 111 1111"),
      reliableParentPhoneKey("091 111 1111")
    );
    assert.equal(
      reliableParentPhoneKey("00385 091 111 1111"),
      reliableParentPhoneKey("+385 91 111 1111")
    );
    const migration = readFileSync(
      resolve("supabase/migrations/20261223160000_parents_import_duplicate_guard_v1.sql"),
      "utf8"
    );
    assert.match(migration, /national like '0%'/);
    assert.equal(reliableParentPhoneKey("3851234567"), "3851234567");
    assert.equal(reliableParentPhoneKey("3851234567"), reliableParentPhoneKey("385 123 4567"));
    assert.notEqual(reliableParentPhoneKey("3851234567"), reliableParentPhoneKey("01234567"));
    const preview = planParentImportRows(
      [mappedRow({ parent1Phone: "3851234567" })],
      children,
      [{ id: 12, firstName: "Iva", lastName: "Horvat", email: null, phone: "385 123 4567" }]
    );
    assert.equal(preview.rows[0]?.parents[0].identityKind, "possible_duplicate");
  });

  await pass("confirm stays closed until the duplicate-guard function is present", () => {
    const actions = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    const schema = readFileSync(resolve("app/dashboard/parents/_lib/parent-schema.ts"), "utf8");
    const confirmStart = actions.indexOf("export async function confirmParentImport");
    const confirmBody = actions.slice(confirmStart);
    assert.match(schema, /parent_import_phone_key/);
    assert.match(confirmBody, /probeParentImportDuplicateGuardLive/);
    assert.ok(
      confirmBody.indexOf("probeParentImportDuplicateGuardLive") <
        confirmBody.indexOf("apply_parent_import_batch")
    );
  });

  await pass("dry run counts a parent reused after an earlier club link", () => {
    const preview = planParentImportRows(
      [
        mappedRow({ rowNumber: 2, parent1Email: "iva@example.com" }),
        mappedRow({
          rowNumber: 3,
          childExternalCode: "1002",
          childFirstName: "Ivan",
          childLastName: "Kovač",
          parent1Email: "iva@example.com",
        }),
      ],
      children,
      [parents[0]!]
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 } },
        { rowNumber: 3, memberId: 2, parent1: { action: "reuse", fromRow: 2, fromSlot: 1 } },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "link");
      assert.equal(planned.writes[1]?.kind, "link");
      assert.equal(summarizeParentImportWrites(planned.writes).reusedParents, 1);
    }
  });

  await pass("PR 82 mapping and PR 83 name confirmation stay in place", () => {
    const croatian = readFileSync(
      resolve("app/dashboard/parents/_lib/parent-import-croatian.test.ts"),
      "utf8"
    );
    const names = readFileSync(
      resolve("app/dashboard/parents/_lib/parent-import-name-resolution.test.ts"),
      "utf8"
    );
    const wizard = readFileSync(
      resolve("app/dashboard/parents/_components/ParentImportWizard.tsx"),
      "utf8"
    );
    assert.match(croatian, /parent1SurnameFirstName/);
    assert.match(names, /Confirm corrected parent name/);
    assert.match(wizard, /Confirm corrected parent name/);
    assert.match(wizard, /Use existing parent/);
    assert.match(wizard, /Use parent from row/);
    assert.match(wizard, /Skip this row/);
  });

  console.log("\nAll parent duplicate protection checks passed.");
}

void main();
