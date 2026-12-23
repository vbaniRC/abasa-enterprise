/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-import-croatian.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ExcelJS from "exceljs";

import {
  inspectParentImportWorkbook,
  parseParentImportWorkbook,
  splitChildSurnameFirstName,
} from "./parent-import-parse";
import {
  buildParentImportWrites,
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
    email: "other@example.com",
    phone: "0922222222",
  },
];

async function workbookBuffer(headers: string[], rows: Array<Array<string | number>>) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Parents");
  sheet.addRow(headers);
  for (const row of rows) {
    sheet.addRow(row);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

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
    parent1FullName: "Horvat Iva",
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

async function main() {
  await pass("Croatian headers map code, child name, and parent name", async () => {
    const buffer = await workbookBuffer(
      ["Šifra", "Prezime i ime", "Ime i prezime roditelja"],
      [["1001", "Horvat Ana", "Horvat Iva"]]
    );
    const inspected = await inspectParentImportWorkbook(buffer);
    assert.equal(inspected.ok, true);
    if (!inspected.ok) {
      return;
    }
    assert.equal(inspected.mapping["1"], "childExternalCode");
    assert.equal(inspected.mapping["2"], "childSurnameFirstName");
    assert.equal(inspected.mapping["3"], "parent1SurnameFirstName");

    const parsed = await parseParentImportWorkbook(buffer);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.childExternalCode, "1001");
      assert.equal(parsed.rows[0]?.childLastName, "Horvat");
      assert.equal(parsed.rows[0]?.childFirstName, "Ana");
      assert.equal(parsed.rows[0]?.parent1FullName, "Horvat Iva");
      assert.equal(parsed.rows[0]?.parent1SurnameFirst, true);
    }
  });

  await pass("English headers still map", async () => {
    const buffer = await workbookBuffer(
      ["Child Code", "Child Name", "Parent 1 Full Name", "Parent 1 Email"],
      [["1001", "Ana Horvat", "Iva Horvat", "iva@example.com"]]
    );
    const parsed = await parseParentImportWorkbook(buffer);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.childExternalCode, "1001");
      assert.equal(parsed.rows[0]?.childFullName, "Ana Horvat");
      assert.equal(parsed.rows[0]?.parent1Email, "iva@example.com");
    }
  });

  await pass("Croatian letters and letter case still match headers", async () => {
    const buffer = await workbookBuffer(
      ["ŠIFRA", "prezime i ime", "IME I PREZIME RODITELJA"],
      [["1002", "Kovač Ivan", "Kovač Ana"]]
    );
    const parsed = await parseParentImportWorkbook(buffer);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.childExternalCode, "1002");
      assert.equal(parsed.rows[0]?.childLastName, "Kovač");
      assert.equal(parsed.rows[0]?.childFirstName, "Ivan");
      assert.equal(parsed.rows[0]?.parent1FullName, "Kovač Ana");
      assert.equal(parsed.rows[0]?.parent1SurnameFirst, true);
    }
  });

  await pass("member code identifies the child before the name", () => {
    const preview = planParentImportRows(
      [mappedRow({ childFirstName: "Wrong", childLastName: "Name" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.childStatus, "matched");
    assert.equal(preview.rows[0]?.matchedChild?.id, 1);
  });

  await pass("bare Telefon and E-mail require an explicit contact choice", async () => {
    const buffer = await workbookBuffer(
      ["Šifra", "Prezime i ime", "Ime i prezime roditelja", "Telefon", "E-mail"],
      [["1001", "Horvat Ana", "Horvat Iva", "0911234567", "iva@example.com"]]
    );
    const inspected = await inspectParentImportWorkbook(buffer);
    assert.equal(inspected.ok, true);
    if (inspected.ok) {
      assert.equal(inspected.mapping["4"], "choose");
      assert.equal(inspected.mapping["5"], "choose");
    }

    const blocked = await parseParentImportWorkbook(buffer);
    assert.equal(blocked.ok, false);

    const parentOwned = await parseParentImportWorkbook(buffer, {
      "1": "childExternalCode",
      "2": "childSurnameFirstName",
      "3": "parent1SurnameFirstName",
      "4": "parent1Phone",
      "5": "parent1Email",
    });
    assert.equal(parentOwned.ok, true);
    if (parentOwned.ok) {
      assert.equal(parentOwned.rows[0]?.parent1Phone, "0911234567");
      assert.equal(parentOwned.rows[0]?.parent1Email, "iva@example.com");
      assert.equal(parentOwned.rows[0]?.childPhone, "");
      assert.equal(parentOwned.rows[0]?.childEmail, "");
    }

    const childOwned = await parseParentImportWorkbook(buffer, {
      "1": "childExternalCode",
      "2": "childSurnameFirstName",
      "3": "parent1SurnameFirstName",
      "4": "childPhone",
      "5": "childEmail",
    });
    assert.equal(childOwned.ok, true);
    if (childOwned.ok) {
      assert.equal(childOwned.rows[0]?.childPhone, "0911234567");
      assert.equal(childOwned.rows[0]?.childEmail, "iva@example.com");
      assert.equal(childOwned.rows[0]?.parent1Phone, "");
    }
  });

  await pass("leading zero and international prefix stay in the phone text", async () => {
    const buffer = await workbookBuffer(
      ["Šifra", "Ime i prezime roditelja", "Telefon"],
      [
        ["1001", "Horvat Iva", "0911234567"],
        ["1002", "Kovač Ana", "+385 91 123 4567"],
      ]
    );
    const parsed = await parseParentImportWorkbook(buffer, {
      "1": "childExternalCode",
      "2": "parent1SurnameFirstName",
      "3": "parent1Phone",
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.parent1Phone, "0911234567");
      assert.equal(parsed.rows[1]?.parent1Phone, "+385 91 123 4567");
    }
  });

  await pass("unknown columns stay unrecognized and skipped", async () => {
    const buffer = await workbookBuffer(
      ["Šifra", "Prezime i ime", "Ime i prezime roditelja", "Napomena"],
      [["1001", "Horvat Ana", "Horvat Iva", "ignore me"]]
    );
    const inspected = await inspectParentImportWorkbook(buffer);
    assert.equal(inspected.ok, true);
    if (inspected.ok) {
      const unknown = inspected.columns.find((column) => column.header === "Napomena");
      assert.equal(unknown?.recognized, false);
      assert.equal(unknown?.suggested, "skip");
    }
    const parsed = await parseParentImportWorkbook(buffer);
    assert.equal(parsed.ok, true);
  });

  await pass("missing parent name is reported and does not become a candidate", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "", parent1Phone: "0911234567" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.parents[0].invalid, "Parent name is missing.");
    assert.equal(preview.newParentCandidates, 0);
  });

  await pass("parents are not joined by name alone", () => {
    const preview = planParentImportRows([mappedRow()], children, parents);
    assert.equal(preview.rows[0]?.parents[0].existingCandidates.length, 0);
    assert.equal(preview.rows[0]?.parents[0].needsNameResolution, true);
    assert.equal(preview.newParentCandidates, 1);
  });

  await pass("one parent can be reused for a second child after manager confirmation", () => {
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
      parents
    );
    const missingChoice = buildParentImportWrites(
      preview,
      [
        { rowNumber: 2, memberId: 1 },
        { rowNumber: 3, memberId: 2 },
      ],
      []
    );
    assert.equal(missingChoice.ok, false);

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
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes[0]?.kind, "link");
      assert.equal(planned.writes[1]?.kind, "link");
    }
  });

  await pass("a third parent stays blocked by the two-parent limit", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1Email: "nova@example.com", parent1FullName: "Horvat Nova" })],
      children,
      parents
    );
    const planned = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: { action: "create", firstName: "Nova", lastName: "Horvat", nameConfirmed: true },
      }],
      [
        { memberId: 1, parentId: 10 },
        { memberId: 1, parentId: 11 },
      ]
    );
    assert.equal(planned.ok, false);
  });

  await pass("preview planning does not write", () => {
    const source = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    const previewStart = source.indexOf("export async function previewParentImport");
    const dryStart = source.indexOf("export async function dryRunParentImport");
    const previewBody = source.slice(previewStart, dryStart);
    assert.match(previewBody, /inspectParentImportWorkbook|parseParentImportWorkbook/);
    assert.doesNotMatch(previewBody, /\.insert\(|\.update\(|\.delete\(|\.rpc\(/);
    const wizard = readFileSync(
      resolve("app/dashboard/parents/_components/ParentImportWizard.tsx"),
      "utf8"
    );
    assert.match(wizard, /Parent contact/);
    assert.match(wizard, /Child contact/);
    assert.match(wizard, /Skip column/);
    assert.match(wizard, /role="alert"/);
    assert.match(wizard, /clearParsedImport/);
    assert.match(wizard, /clearImportFile/);
  });

  await pass("club parent names stay surname first", () => {
    const preview = planParentImportRows([mappedRow()], children, parents);
    const slot = preview.rows[0]?.parents[0];
    assert.equal(slot?.fullName, "Horvat Iva");
    assert.equal(slot?.needsNameResolution, true);
    assert.equal(slot?.firstName, null);
    assert.equal(slot?.lastName, null);
    assert.equal(slot?.nameCandidates[0]?.order, "surname-first");
    assert.equal(slot?.nameCandidates[0]?.firstName, "Iva");
    assert.equal(slot?.nameCandidates[0]?.lastName, "Horvat");

    const planned = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: { action: "create", firstName: "Iva", lastName: "Horvat", nameConfirmed: true },
      }],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok && planned.writes[0]?.kind === "create_and_link") {
      assert.equal(planned.writes[0].firstName, "Iva");
      assert.equal(planned.writes[0].lastName, "Horvat");
    }
  });

  await pass("two parent name mappings cannot overwrite each other", async () => {
    const buffer = await workbookBuffer(
      ["Šifra", "Ime i prezime roditelja", "Parent 1 Full Name"],
      [["1001", "Horvat Iva", ""]]
    );
    const parsed = await parseParentImportWorkbook(buffer, {
      "1": "childExternalCode",
      "2": "parent1SurnameFirstName",
      "3": "parent1FullName",
    });
    assert.equal(parsed.ok, false);
    if (parsed.ok === false) {
      assert.match(parsed.message, /cannot both map to the same field/);
    }
  });

  await pass("combined parent names are not imported as one person", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Kovač Petra i Kovač Ivan" })],
      children,
      parents
    );
    assert.equal(preview.rows[0]?.parents[0].invalid, "Parent cell contains more than one name.");
    assert.equal(preview.newParentCandidates, 0);
    const planned = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: { action: "create" } }],
      []
    );
    assert.equal(planned.ok, false);
  });

  await pass("surname-first split keeps Croatian letters", () => {
    const split = splitChildSurnameFirstName("Kovač Ivan");
    assert.equal(split.ok, true);
    if (split.ok) {
      assert.equal(split.lastName, "Kovač");
      assert.equal(split.firstName, "Ivan");
    }
  });

  console.log("\nAll Croatian parents import checks passed.");
}

void main();
