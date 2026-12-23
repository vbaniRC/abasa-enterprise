/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-guardians.test.ts
 */
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

import {
  activeParentLimitReached,
  normalizeParentPhone,
  parseParentRelation,
  splitParentFullName,
} from "./parent-input";
import { parseParentImportWorkbook } from "./parent-import-parse";
import {
  buildParentImportWrites,
  canonicalParentImportKey,
  planParentImportRows,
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
    firstName: "Mia",
    lastName: "Horvat",
    email: null,
    externalCode: "M-1",
    oib: null,
  },
  {
    id: 2,
    firstName: "Luka",
    lastName: "Horvat",
    email: null,
    externalCode: "M-2",
    oib: null,
  },
  {
    id: 3,
    firstName: "Mia",
    lastName: "Horvat",
    email: null,
    externalCode: "M-3",
    oib: null,
  },
];

const parents = [
  {
    id: 10,
    firstName: "Ana",
    lastName: "Horvat",
    email: "ana@example.com",
    phone: "+385911234567",
  },
];

function row(overrides: Partial<ParentImportRowInput> = {}): ParentImportRowInput {
  return {
    rowNumber: 2,
    childFirstName: "Mia",
    childLastName: "Horvat",
    childFullName: "",
    childEmail: "",
    childPhone: "",
    childExternalCode: "M-1",
    childOib: "",
    parent1FullName: "Ana Horvat",
    parent1SurnameFirst: false,
    parent1Email: "ana@example.com",
    parent1Phone: "+385 91 123 4567",
    parent1Relationship: "Mother",
    parent2FullName: "Ivan Horvat",
    parent2SurnameFirst: false,
    parent2Email: "",
    parent2Phone: "0981234567",
    parent2Relationship: "Father",
    ...overrides,
  };
}

async function workbook(rows: string[][]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Parents");
  sheet.addRow([
    "First name",
    "Last name",
    "External code",
    "Parent 1 Full Name",
    "Parent 1 Email",
    "Parent 1 Phone",
    "Parent 1 Relationship",
    "Parent 2 Full Name",
    "Parent 2 Email",
    "Parent 2 Phone",
    "Parent 2 Relationship",
  ]);
  for (const item of rows) {
    sheet.addRow(item);
  }
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  return parseParentImportWorkbook(buffer);
}

async function main() {
  await pass("create parent name split keeps Croatian characters", () => {
    const split = splitParentFullName("Ana Čović");
    assert.equal(split.ok, true);
    if (split.ok) {
      assert.equal(split.firstName, "Ana");
      assert.equal(split.lastName, "Čović");
    }
  });

  await pass("international phone prefix is preserved for matching", () => {
    assert.equal(normalizeParentPhone("+385 91 123 4567"), "+385911234567");
  });

  await pass("relationship types include mother and father", () => {
    assert.equal(parseParentRelation("Mother"), "mother");
    assert.equal(parseParentRelation("Father"), "father");
  });

  await pass("third active parent is rejected by the version 1.0 limit", () => {
    assert.equal(activeParentLimitReached(2), true);
    assert.equal(activeParentLimitReached(1), false);
  });

  await pass("valid workbook keeps optional parent 2 empty", async () => {
    const parsed = await workbook([
      ["Mia", "Horvat", "M-1", "Ana Horvat", "ana@example.com", "+385911234567", "Mother", "", "", "", ""],
    ]);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.parent2FullName, "");
      assert.equal(parsed.rows[0]?.parent1Phone, "+385911234567");
    }
  });

  await pass("matched child and existing parent candidate stay club scoped", () => {
    const preview = planParentImportRows([row()], children, parents);
    assert.equal(preview.matchedChildren, 1);
    assert.equal(preview.rows[0]?.parents[0].existingCandidates[0]?.id, 10);
    assert.equal(preview.rows[0]?.parents[1].existingCandidates.length, 0);
  });

  await pass("ambiguous child match is not auto-confirmed", () => {
    const preview = planParentImportRows(
      [row({ childExternalCode: "", childFirstName: "Mia", childLastName: "Horvat" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.childStatus, "ambiguous");
  });

  await pass("unknown child stays unmatched", () => {
    const preview = planParentImportRows(
      [row({ childExternalCode: "NOPE", childFirstName: "Iva", childLastName: "Unknown" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.childStatus, "unmatched");
  });

  await pass("empty parent fields do not create a parent candidate", () => {
    const preview = planParentImportRows(
      [row({ parent1FullName: "", parent1Email: "", parent1Phone: "", parent1Relationship: "", parent2FullName: "", parent2Phone: "", parent2Relationship: "" })],
      children,
      parents
    );
    assert.equal(preview.newParentCandidates, 0);
    assert.equal(preview.rows[0]?.parents[0].empty, true);
  });

  await pass("dry-run writes require explicit parent confirmation", () => {
    const preview = planParentImportRows([row()], children, parents);
    const missing = buildParentImportWrites(preview, [{ rowNumber: 2, memberId: 1 }], []);
    assert.equal(missing.ok, false);
  });

  await pass("confirmed import links an existing parent and creates the second", () => {
    const preview = planParentImportRows([row()], children, parents);
    const planned = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "link", parentId: 10 },
          parent2: { action: "create", firstName: "Ivan", lastName: "Horvat", nameConfirmed: true },
        },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "link");
      assert.equal(planned.writes[1]?.kind, "create_and_link");
    }
  });

  await pass("repeated import skips an existing relationship", () => {
    const preview = planParentImportRows([row()], children, parents);
    const planned = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "link", parentId: 10 },
          parent2: { action: "skip" },
        },
      ],
      [{ memberId: 1, parentId: 10 }]
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "skip");
    }
  });

  await pass("two children can share one confirmed parent", () => {
    const preview = planParentImportRows(
      [
        row({ rowNumber: 2, childExternalCode: "M-1" }),
        row({
          rowNumber: 3,
          childExternalCode: "M-2",
          childFirstName: "Luka",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
      ],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 }, parent2: { action: "create", firstName: "Ivan", lastName: "Horvat", nameConfirmed: true } },
        { rowNumber: 3, memberId: 2, parent1: { action: "link", parentId: 10 } },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      const links = planned.writes.filter((write) => write.kind === "link");
      assert.equal(links.length, 2);
    }
  });

  await pass("create is blocked when the same club email already exists", () => {
    const preview = planParentImportRows([row()], children, parents);
    const planned = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "create", firstName: "Ana", lastName: "Horvat", nameConfirmed: true },
          parent2: { action: "skip" },
        },
      ],
      []
    );
    assert.equal(planned.ok, false);
  });

  await pass("unknown child code does not fall back to a matching name", () => {
    const preview = planParentImportRows(
      [row({ childExternalCode: "NOPE" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.childStatus, "unmatched");
    assert.equal(preview.rows[0]?.matchedChild, null);
  });

  await pass("unmatched child can be confirmed from this club", () => {
    const preview = planParentImportRows(
      [row({ childExternalCode: "NOPE", childFirstName: "Iva", childLastName: "Unknown" })],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "link", parentId: 10 },
          parent2: { action: "create", firstName: "Ivan", lastName: "Horvat", nameConfirmed: true },
        },
      ],
      [],
      2,
      children.map((child) => child.id)
    );
    assert.equal(planned.ok, true);
  });

  await pass("idempotency key stays stable when resolutions are reordered", () => {
    const left = canonicalParentImportKey(
      "club-a",
      [row()],
      [
        { rowNumber: 3, skipRow: false, memberId: 2 },
        { rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 } },
      ]
    );
    const right = canonicalParentImportKey(
      "club-a",
      [row()],
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 } },
        { rowNumber: 3, memberId: 2 },
      ]
    );
    assert.equal(left, right);
  });

  await pass("later row can reuse a parent created earlier in the same import", () => {
    const preview = planParentImportRows(
      [
        row({
          rowNumber: 2,
          parent1FullName: "Maja Novak",
          parent1Email: "maja@example.com",
          parent1Phone: "",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
        row({
          rowNumber: 3,
          childExternalCode: "M-2",
          childFirstName: "Luka",
          parent1FullName: "Maja Novak",
          parent1Email: "maja@example.com",
          parent1Phone: "",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
      ],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "create", firstName: "Maja", lastName: "Novak", nameConfirmed: true } },
        {
          rowNumber: 3,
          memberId: 2,
          parent1: { action: "reuse", fromRow: 2, fromSlot: 1 },
        },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "create_and_link");
      assert.equal(planned.writes[1]?.kind, "link_batch");
    }
  });

  await pass("second create with the same email in one import is rejected", () => {
    const preview = planParentImportRows(
      [
        row({
          rowNumber: 2,
          parent1FullName: "Maja Novak",
          parent1Email: "maja@example.com",
          parent1Phone: "",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
        row({
          rowNumber: 3,
          childExternalCode: "M-2",
          childFirstName: "Luka",
          parent1FullName: "Maja Novak",
          parent1Email: "maja@example.com",
          parent1Phone: "",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
      ],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "create", firstName: "Maja", lastName: "Novak", nameConfirmed: true } },
        { rowNumber: 3, memberId: 2, parent1: { action: "create", firstName: "Maja", lastName: "Novak", nameConfirmed: true } },
      ],
      []
    );
    assert.equal(planned.ok, false);
  });

  await pass("same-row parent emails are rejected until one parent is skipped", () => {
    const preview = planParentImportRows(
      [row({ parent2Email: "ana@example.com", parent2FullName: "Ivan Horvat" })],
      children,
      parents
    );
    const blocked = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "link", parentId: 10 },
          parent2: { action: "create", firstName: "Ivan", lastName: "Horvat", nameConfirmed: true },
        },
      ],
      []
    );
    assert.equal(blocked.ok, false);
    const resolved = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "link", parentId: 10 },
          parent2: { action: "skip" },
        },
      ],
      []
    );
    assert.equal(resolved.ok, true);
  });

  await pass("text phone cells keep a leading zero", async () => {
    const parsed = await workbook([
      ["Mia", "Horvat", "M-1", "Ana Horvat", "ana@example.com", "0911234567", "Mother", "", "", "", ""],
    ]);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.parent1Phone, "0911234567");
    }
  });

  await pass("manager can confirm a child when the row has no child identity", () => {
    const preview = planParentImportRows(
      [
        row({
          childFirstName: "",
          childLastName: "",
          childFullName: "",
          childExternalCode: "",
          childOib: "",
          childEmail: "",
          childPhone: "",
        }),
      ],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.childStatus, "invalid");
    const blocked = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, parent1: { action: "link", parentId: 10 }, parent2: { action: "skip" } }],
      [],
      2,
      children.map((child) => child.id)
    );
    assert.equal(blocked.ok, false);
    const planned = buildParentImportWrites(
      preview,
      [
        {
          rowNumber: 2,
          memberId: 1,
          parent1: { action: "link", parentId: 10 },
          parent2: { action: "skip" },
        },
      ],
      [],
      2,
      children.map((child) => child.id)
    );
    assert.equal(planned.ok, true);
  });

  await pass("reusing a new parent skips a repeated child relationship", () => {
    const preview = planParentImportRows(
      [
        row({
          rowNumber: 2,
          parent1FullName: "Maja Novak",
          parent1Email: "maja@example.com",
          parent1Phone: "",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
        row({
          rowNumber: 3,
          childExternalCode: "M-1",
          parent1FullName: "Maja Novak",
          parent1Email: "maja@example.com",
          parent1Phone: "",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
      ],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "create", firstName: "Maja", lastName: "Novak", nameConfirmed: true } },
        {
          rowNumber: 3,
          memberId: 1,
          parent1: { action: "reuse", fromRow: 2, fromSlot: 1 },
        },
      ],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "create_and_link");
      assert.equal(planned.writes[1]?.kind, "skip");
    }
  });

  await pass("an already linked parent can still be reused on a later row", () => {
    const preview = planParentImportRows(
      [
        row({
          rowNumber: 2,
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
        row({
          rowNumber: 3,
          childExternalCode: "M-2",
          childFirstName: "Luka",
          parent2FullName: "",
          parent2Phone: "",
          parent2Relationship: "",
        }),
      ],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1, parent1: { action: "link", parentId: 10 } },
        {
          rowNumber: 3,
          memberId: 2,
          parent1: { action: "reuse", fromRow: 2, fromSlot: 1 },
        },
      ],
      [{ memberId: 1, parentId: 10 }]
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "skip");
      assert.equal(planned.writes[1]?.kind, "link");
    }
  });

  await pass("zero-padded numeric phone cells keep a leading zero", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Parents");
    sheet.addRow([
      "First name",
      "Last name",
      "External code",
      "Parent 1 Full Name",
      "Parent 1 Email",
      "Parent 1 Phone",
      "Parent 1 Relationship",
    ]);
    const data = sheet.addRow(["Mia", "Horvat", "M-1", "Ana Horvat", "ana@example.com", 911234567, "Mother"]);
    data.getCell(6).numFmt = "0000000000";
    const parsed = await parseParentImportWorkbook(Buffer.from(await book.xlsx.writeBuffer()));
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.parent1Phone, "0911234567");
    }
  });

  console.log("\nAll parents and guardians checks passed.");
}

void main();
