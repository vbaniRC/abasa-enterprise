import assert from "node:assert/strict";
import test from "node:test";

import { parentsExportMessages, resolveParentsExportLocale } from "./parents-export-i18n";
import {
  PARENTS_EXCEL_STORAGE_KEY,
  PARENTS_PRINT_COLUMN_IDS,
  PARENTS_PRINT_STORAGE_KEY,
  defaultParentsPrintPreference,
  formatParentsLinkedChildren,
  formatParentsLinkedRelationships,
  moveParentsPrintColumn,
  parseParentsExportColumns,
  parseParentsPrintColumns,
  parentsPrintCell,
  parentsPrintUsesLandscape,
  readParentsExcelPreference,
  readParentsPrintPreference,
  selectedParentsPrintColumns,
  serializeParentsPrintColumns,
  writeParentsExcelPreference,
  writeParentsPrintPreference,
  type ParentsPrintRow,
} from "./parents-print-columns";

const sample: ParentsPrintRow = {
  name: "Šime Đurić",
  email: "sime.djuric@example-club.hr",
  phone: "+385 91 111 222",
  children: "Mia Horvat; Luka Horvat",
  relationship: "Mia Horvat (Mother); Luka Horvat (Father)",
  created: "2024-03-09T10:00:00.000Z",
};

test("default parents export locale is English", () => {
  assert.equal(resolveParentsExportLocale(undefined), "en");
  assert.equal(parentsExportMessages().reportTitle, "PARENTS & GUARDIANS DIRECTORY");
  assert.equal(parentsExportMessages("hr").locale, "hr");
  assert.equal(parentsExportMessages("de").locale, "en");
});

test("column registry includes schema-supported parent fields only", () => {
  assert.deepEqual([...PARENTS_PRINT_COLUMN_IDS], [
    "name",
    "email",
    "phone",
    "children",
    "relationship",
    "created",
  ]);
  assert.equal(PARENTS_PRINT_COLUMN_IDS.includes("address" as never), false);
});

test("print columns keep a valid custom order and drop unknown ids", () => {
  assert.deepEqual(parseParentsPrintColumns("phone,name,oib,phone"), ["phone", "name"]);
  assert.deepEqual(parseParentsPrintColumns(""), [
    "name",
    "email",
    "phone",
    "children",
    "relationship",
  ]);
  assert.equal(serializeParentsPrintColumns(["created", "name"]), "created,name");
});

test("excel columns can be empty so the dialog can reject the export", () => {
  assert.deepEqual(parseParentsExportColumns([]), []);
  assert.deepEqual(parseParentsExportColumns(["children", "name"]), [
    "children",
    "name",
  ]);
});

test("linked children stay readable names in one cell", () => {
  assert.equal(
    formatParentsLinkedChildren([
      { firstName: "Mia", lastName: "Horvat" },
      { firstName: "Luka", lastName: "Horvat" },
    ]),
    "Mia Horvat; Luka Horvat"
  );
  assert.equal(parentsPrintCell(sample, "children"), "Mia Horvat; Luka Horvat");
  assert.equal(
    formatParentsLinkedRelationships(
      [
        { firstName: "Mia", lastName: "Horvat", relation: "mother" },
        { firstName: "Luka", lastName: "Horvat", relation: "father" },
      ],
      (relation) => (relation === "mother" ? "Mother" : "Father")
    ),
    "Mia Horvat (Mother); Luka Horvat (Father)"
  );
  assert.equal(
    parentsPrintCell(sample, "relationship"),
    "Mia Horvat (Mother); Luka Horvat (Father)"
  );
  assert.equal(parentsPrintCell(sample, "created"), "2024-03-09");
});

test("column order can move up and down", () => {
  assert.deepEqual(moveParentsPrintColumn(["name", "email", "phone"], "email", -1), [
    "email",
    "name",
    "phone",
  ]);
  assert.equal(parentsPrintUsesLandscape([...PARENTS_PRINT_COLUMN_IDS]), true);
});

test("print and excel preferences use separate storage keys", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  writeParentsPrintPreference(storage, {
    order: ["phone", "name", "email", "children", "relationship", "created"],
    selected: ["phone", "name"],
  });
  writeParentsExcelPreference(storage, {
    order: ["created", "name", "email", "phone", "children", "relationship"],
    selected: ["created"],
  });
  assert.deepEqual(readParentsPrintPreference(storage).selected, ["phone", "name"]);
  assert.deepEqual(readParentsExcelPreference(storage).selected, ["created"]);
  assert.equal(store.has(PARENTS_PRINT_STORAGE_KEY), true);
  assert.equal(store.has(PARENTS_EXCEL_STORAGE_KEY), true);
  assert.deepEqual(
    selectedParentsPrintColumns(defaultParentsPrintPreference()),
    ["name", "email", "phone", "children", "relationship"]
  );
});
