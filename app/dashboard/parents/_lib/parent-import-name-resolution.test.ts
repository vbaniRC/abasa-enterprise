/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-import-name-resolution.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ExcelJS from "exceljs";

import { parseParentImportWorkbook } from "./parent-import-parse";
import {
  PARENT_NAME_CONFIRM_MESSAGE,
  PARENT_NAME_SINGLE_MESSAGE,
  buildParentImportWrites,
  parentNameCandidates,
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
  await pass("two-part names keep both surname orders", () => {
    const surnameFirst = parentNameCandidates("Šabanović Mirna");
    assert.deepEqual(
      surnameFirst.map((candidate) => [candidate.order, candidate.firstName, candidate.lastName]),
      [
        ["given-first", "Šabanović", "Mirna"],
        ["surname-first", "Mirna", "Šabanović"],
      ]
    );

    const givenFirst = parentNameCandidates("Mirna Šabanović");
    assert.equal(givenFirst[0]?.firstName, "Mirna");
    assert.equal(givenFirst[0]?.lastName, "Šabanović");
    assert.equal(givenFirst[1]?.firstName, "Šabanović");
    assert.equal(givenFirst[1]?.lastName, "Mirna");
  });

  await pass("three-part names keep both supported orders", () => {
    const givenFirst = parentNameCandidates("Martina Mihaela Anđelić");
    assert.equal(givenFirst[0]?.order, "given-first");
    assert.equal(givenFirst[0]?.firstName, "Martina Mihaela");
    assert.equal(givenFirst[0]?.lastName, "Anđelić");
    assert.equal(givenFirst[1]?.order, "surname-first");
    assert.equal(givenFirst[1]?.firstName, "Mihaela Anđelić");
    assert.equal(givenFirst[1]?.lastName, "Martina");

    const surnameFirst = parentNameCandidates("Anđelić Martina Mihaela");
    assert.equal(surnameFirst[1]?.firstName, "Martina Mihaela");
    assert.equal(surnameFirst[1]?.lastName, "Anđelić");
  });

  await pass("Croatian letters stay in unresolved parent names", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Martina Mihaela Anđelić" })],
      children,
      []
    );
    const slot = preview.rows[0]?.parents[0];
    assert.equal(slot?.fullName, "Martina Mihaela Anđelić");
    assert.equal(slot?.needsNameResolution, true);
    assert.equal(slot?.invalid, PARENT_NAME_CONFIRM_MESSAGE);
    const givenFirst = slot?.nameCandidates.find((candidate) => candidate.order === "given-first");
    assert.equal(givenFirst?.firstName, "Martina Mihaela");
    assert.equal(givenFirst?.lastName, "Anđelić");
    assert.equal(slot?.firstName, null);
    assert.equal(preview.newParentCandidates, 1);
  });

  await pass("a single-part name requires manual completion or skip", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Matunec" })],
      children,
      []
    );
    const slot = preview.rows[0]?.parents[0];
    assert.equal(slot?.invalid, PARENT_NAME_SINGLE_MESSAGE);
    assert.equal(slot?.needsNameResolution, true);
    assert.equal(slot?.nameCandidates.length, 0);
    assert.equal(preview.newParentCandidates, 0);

    const blocked = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, parent1: { action: "create" } }],
      []
    );
    assert.equal(blocked.ok, false);

    const completed = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: {
          action: "create",
          firstName: "Iva",
          lastName: "Matunec",
          nameConfirmed: true,
        },
      }],
      []
    );
    assert.equal(completed.ok, true);
    if (completed.ok && completed.writes[0]?.kind === "create_and_link") {
      assert.equal(completed.writes[0].firstName, "Iva");
      assert.equal(completed.writes[0].lastName, "Matunec");
    }
  });

  await pass("manual resolution writes the confirmed first and last name", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Mirna Šabanović", parent1SurnameFirst: true })],
      children,
      []
    );
    assert.equal(preview.rows[0]?.parents[0].firstName, null);
    assert.equal(preview.rows[0]?.parents[0].lastName, null);

    const unconfirmed = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: { action: "create", firstName: "Mirna", lastName: "Šabanović" },
      }],
      []
    );
    assert.equal(unconfirmed.ok, false);

    const planned = buildParentImportWrites(
      preview,
      [{
        rowNumber: 2,
        memberId: 1,
        parent1: {
          action: "create",
          firstName: "Mirna",
          lastName: "Šabanović",
          nameConfirmed: true,
        },
      }],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok && planned.writes[0]?.kind === "create_and_link") {
      assert.equal(planned.writes[0].firstName, "Mirna");
      assert.equal(planned.writes[0].lastName, "Šabanović");
    }
  });

  await pass("skipping a row leaves an unresolved parent name unwritten", () => {
    const preview = planParentImportRows(
      [mappedRow({ parent1FullName: "Matunec" })],
      children,
      []
    );
    const planned = buildParentImportWrites(
      preview,
      [{ rowNumber: 2, memberId: 1, skipRow: true }],
      []
    );
    assert.equal(planned.ok, true);
    if (planned.ok) {
      assert.equal(planned.writes.length, 1);
      assert.equal(planned.writes[0]?.kind, "skip");
    }
  });

  await pass("preview planning does not write", () => {
    const source = readFileSync(resolve("app/dashboard/parents/_lib/parent-import-actions.ts"), "utf8");
    const previewStart = source.indexOf("export async function previewParentImport");
    const dryStart = source.indexOf("export async function dryRunParentImport");
    const previewBody = source.slice(previewStart, dryStart);
    assert.match(previewBody, /planParentImportRows/);
    assert.doesNotMatch(previewBody, /\.insert\(|\.update\(|\.delete\(|\.rpc\(/);

    const wizard = readFileSync(
      resolve("app/dashboard/parents/_components/ParentImportWizard.tsx"),
      "utf8"
    );
    assert.match(wizard, /Original name:/);
    assert.match(wizard, /Parent first name/);
    assert.match(wizard, /Parent last name/);
    assert.match(wizard, /Confirm corrected parent name/);
    assert.match(wizard, /Skip this row/);
  });

  await pass("PR 82 Croatian mapping still recognizes club headers", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Parents");
    sheet.addRow(["Šifra", "Prezime i ime", "Ime i prezime roditelja", "Telefon", "E-mail"]);
    sheet.addRow(["1001", "Horvat Ana", "Horvat Iva", "0911234567", "iva@example.com"]);
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    const blocked = await parseParentImportWorkbook(buffer);
    assert.equal(blocked.ok, false);

    const parsed = await parseParentImportWorkbook(buffer, {
      "1": "childExternalCode",
      "2": "childSurnameFirstName",
      "3": "parent1SurnameFirstName",
      "4": "parent1Phone",
      "5": "parent1Email",
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.rows[0]?.childLastName, "Horvat");
      assert.equal(parsed.rows[0]?.childFirstName, "Ana");
      assert.equal(parsed.rows[0]?.parent1FullName, "Horvat Iva");
      assert.equal(parsed.rows[0]?.parent1SurnameFirst, true);
      assert.equal(parsed.rows[0]?.parent1Phone, "0911234567");
    }
  });

  console.log("\nAll parent name resolution checks passed.");
}

void main();
