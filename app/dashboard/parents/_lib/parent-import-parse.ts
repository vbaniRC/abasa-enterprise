import ExcelJS from "exceljs";

import type { ParentImportRowInput } from "./parent-import-plan";

export const PARENT_IMPORT_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const PARENT_IMPORT_MAX_ROWS = 2000;

export const PARENT_IMPORT_TARGETS = [
  "childExternalCode",
  "childFirstName",
  "childLastName",
  "childFullName",
  "childSurnameFirstName",
  "childEmail",
  "childPhone",
  "childOib",
  "parent1FullName",
  "parent1SurnameFirstName",
  "parent1Email",
  "parent1Phone",
  "parent1Relationship",
  "parent2FullName",
  "parent2SurnameFirstName",
  "parent2Email",
  "parent2Phone",
  "parent2Relationship",
  "skip",
  "choose",
] as const;

export type ParentImportTarget = (typeof PARENT_IMPORT_TARGETS)[number];

export type ParentImportColumnInspection = {
  index: number;
  header: string;
  suggested: ParentImportTarget;
  recognized: boolean;
  contactChoiceRequired: boolean;
};

export type ParentImportMapping = Record<string, ParentImportTarget>;

const TARGET_SET = new Set<string>(PARENT_IMPORT_TARGETS);

const HEADER_ALIASES: Record<string, ParentImportTarget> = {
  "first name": "childFirstName",
  ime: "childFirstName",
  "last name": "childLastName",
  prezime: "childLastName",
  "full name": "childFullName",
  "ime i prezime": "childFullName",
  "child full name": "childFullName",
  "child name": "childFullName",
  "prezime i ime": "childSurnameFirstName",
  "external code": "childExternalCode",
  "child code": "childExternalCode",
  "member code": "childExternalCode",
  sifra: "childExternalCode",
  oib: "childOib",
  "child email": "childEmail",
  "email djeteta": "childEmail",
  "e-mail djeteta": "childEmail",
  "child phone": "childPhone",
  "telefon djeteta": "childPhone",
  "parent 1 full name": "parent1FullName",
  "parent full name": "parent1FullName",
  "ime i prezime roditelja": "parent1SurnameFirstName",
  "parent 1 email": "parent1Email",
  "parent email": "parent1Email",
  "e-mail roditelja": "parent1Email",
  "email roditelja": "parent1Email",
  "parent 1 phone": "parent1Phone",
  "parent phone": "parent1Phone",
  "telefon roditelja": "parent1Phone",
  "parent 1 relationship": "parent1Relationship",
  "parent 2 full name": "parent2FullName",
  "parent 2 email": "parent2Email",
  "parent 2 phone": "parent2Phone",
  "parent 2 relationship": "parent2Relationship",
};

const AMBIGUOUS_EMAIL = new Set(["email", "e-mail", "mail"]);
const AMBIGUOUS_PHONE = new Set(["telefon", "tel", "phone", "mobitel", "mobile"]);

export function normalizeParentImportHeader(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function paddedNumericText(cell: ExcelJS.Cell): string | null {
  if (typeof cell.value !== "number" || !Number.isFinite(cell.value)) {
    return null;
  }

  const format = typeof cell.numFmt === "string" ? cell.numFmt : "";
  if (!/^0+$/.test(format)) {
    return null;
  }

  const digits = String(Math.trunc(Math.abs(cell.value)));
  return digits.padStart(format.length, "0");
}

function cellText(cell: ExcelJS.Cell): string {
  const padded = paddedNumericText(cell);
  if (padded) {
    return padded;
  }

  if (typeof cell.text === "string" && cell.text.trim()) {
    return cell.text.trim();
  }

  const value = cell.value;

  if (value == null) {
    return "";
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === "object" && "text" in value && typeof value.text === "string") {
    return value.text.trim();
  }

  if (typeof value === "object" && "result" in value && value.result != null) {
    return String(value.result).trim();
  }

  return "";
}

function emptyRow(rowNumber: number): ParentImportRowInput {
  return {
    rowNumber,
    childFirstName: "",
    childLastName: "",
    childFullName: "",
    childEmail: "",
    childPhone: "",
    childExternalCode: "",
    childOib: "",
    parent1FullName: "",
    parent1SurnameFirst: false,
    parent1Email: "",
    parent1Phone: "",
    parent1Relationship: "",
    parent2FullName: "",
    parent2SurnameFirst: false,
    parent2Email: "",
    parent2Phone: "",
    parent2Relationship: "",
  };
}

export function splitChildSurnameFirstName(fullName: string):
  | { ok: true; firstName: string; lastName: string }
  | { ok: false; message: string } {
  const tokens = fullName.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);

  if (tokens.length < 2) {
    return {
      ok: false,
      message: "Enter the child surname and first name.",
    };
  }

  return {
    ok: true,
    firstName: tokens[tokens.length - 1] ?? "",
    lastName: tokens.slice(0, -1).join(" "),
  };
}

function suggestTarget(header: string): {
  suggested: ParentImportTarget;
  recognized: boolean;
  contactChoiceRequired: boolean;
} {
  const normalized = normalizeParentImportHeader(header);

  if (!normalized) {
    return { suggested: "skip", recognized: false, contactChoiceRequired: false };
  }

  if (AMBIGUOUS_EMAIL.has(normalized) || AMBIGUOUS_PHONE.has(normalized)) {
    return { suggested: "choose", recognized: true, contactChoiceRequired: true };
  }

  const alias = HEADER_ALIASES[normalized];
  if (alias) {
    return { suggested: alias, recognized: true, contactChoiceRequired: false };
  }

  return { suggested: "skip", recognized: false, contactChoiceRequired: false };
}

async function loadSheet(buffer: Uint8Array): Promise<
  | { ok: true; sheet: ExcelJS.Worksheet }
  | { ok: false; message: string }
> {
  if (buffer.byteLength === 0) {
    return { ok: false, message: "Choose an Excel file." };
  }

  if (buffer.byteLength > PARENT_IMPORT_MAX_FILE_BYTES) {
    return { ok: false, message: "The Excel file is larger than 2 MiB." };
  }

  const workbook = new ExcelJS.Workbook();

  try {
    await workbook.xlsx.load(Buffer.from(buffer) as never);
  } catch {
    return { ok: false, message: "The file is not a readable Excel workbook." };
  }

  const sheet = workbook.worksheets[0];

  if (!sheet) {
    return { ok: false, message: "The workbook has no sheet." };
  }

  return { ok: true, sheet };
}

function readHeaders(sheet: ExcelJS.Worksheet): ParentImportColumnInspection[] {
  const columns: ParentImportColumnInspection[] = [];
  const headerRow = sheet.getRow(1);

  headerRow.eachCell((cell, columnNumber) => {
    const header = cellText(cell);
    if (!header) {
      return;
    }

    const suggestion = suggestTarget(header);
    columns.push({
      index: columnNumber,
      header,
      ...suggestion,
    });
  });

  return columns;
}

export function suggestedParentImportMapping(
  columns: ParentImportColumnInspection[]
): ParentImportMapping {
  const mapping: ParentImportMapping = {};

  for (const column of columns) {
    mapping[String(column.index)] = column.suggested;
  }

  return mapping;
}

export function parseParentImportMapping(value: unknown): ParentImportMapping | null {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const mapping: ParentImportMapping = {};

  for (const [key, target] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d+$/.test(key) || typeof target !== "string" || !TARGET_SET.has(target)) {
      return null;
    }

    mapping[key] = target as ParentImportTarget;
  }

  return mapping;
}

function writtenFields(target: ParentImportTarget): string[] {
  if (target === "skip" || target === "choose") {
    return [];
  }

  if (target === "childSurnameFirstName") {
    return ["childFullName", "childFirstName", "childLastName"];
  }

  if (target === "parent1FullName" || target === "parent1SurnameFirstName") {
    return ["parent1FullName"];
  }

  if (target === "parent2FullName" || target === "parent2SurnameFirstName") {
    return ["parent2FullName"];
  }

  return [target];
}

function mappingProblem(
  columns: ParentImportColumnInspection[],
  mapping: ParentImportMapping
): string | null {
  const used = new Map<string, string>();
  const targets = new Set<ParentImportTarget>();

  for (const column of columns) {
    const target = mapping[String(column.index)] ?? column.suggested;

    if (target === "choose") {
      return `Choose whether ${column.header} is a parent contact, a child contact, or skipped.`;
    }

    if (target === "skip") {
      continue;
    }

    for (const field of writtenFields(target)) {
      const previous = used.get(field);
      if (previous) {
        return `${column.header} and ${previous} cannot both map to the same field.`;
      }
      used.set(field, column.header);
    }

    targets.add(target);
  }

  const hasChild =
    targets.has("childSurnameFirstName") ||
    targets.has("childFullName") ||
    (targets.has("childFirstName") && targets.has("childLastName")) ||
    targets.has("childExternalCode") ||
    targets.has("childOib");
  const hasParent =
    targets.has("parent1FullName") ||
    targets.has("parent1SurnameFirstName") ||
    targets.has("parent1Email") ||
    targets.has("parent1Phone") ||
    targets.has("parent2FullName") ||
    targets.has("parent2SurnameFirstName");

  if (!hasChild || !hasParent) {
    return "The sheet needs a child name or code column and a parent name or contact column.";
  }

  return null;
}

function assignField(
  row: ParentImportRowInput,
  target: ParentImportTarget,
  text: string
) {
  if (target === "skip" || target === "choose") {
    return;
  }

  if (target === "childSurnameFirstName") {
    row.childFullName = text;
    const split = splitChildSurnameFirstName(text);
    if (split.ok) {
      row.childFirstName = split.firstName;
      row.childLastName = split.lastName;
    }
    return;
  }

  if (target === "parent1SurnameFirstName") {
    row.parent1FullName = text;
    row.parent1SurnameFirst = true;
    return;
  }

  if (target === "parent2SurnameFirstName") {
    row.parent2FullName = text;
    row.parent2SurnameFirst = true;
    return;
  }

  if (target === "parent1FullName") {
    row.parent1FullName = text;
    row.parent1SurnameFirst = false;
    return;
  }

  if (target === "parent2FullName") {
    row.parent2FullName = text;
    row.parent2SurnameFirst = false;
    return;
  }

  row[target] = text;
}

export async function inspectParentImportWorkbook(buffer: Uint8Array): Promise<
  | {
      ok: true;
      columns: ParentImportColumnInspection[];
      mapping: ParentImportMapping;
    }
  | { ok: false; message: string }
> {
  const loaded = await loadSheet(buffer);

  if (loaded.ok === false) {
    return loaded;
  }

  const columns = readHeaders(loaded.sheet);

  if (columns.length === 0) {
    return { ok: false, message: "The sheet has no header row." };
  }

  return {
    ok: true,
    columns,
    mapping: suggestedParentImportMapping(columns),
  };
}

export async function parseParentImportWorkbook(
  buffer: Uint8Array,
  mappingInput?: ParentImportMapping
): Promise<
  | {
      ok: true;
      rows: ParentImportRowInput[];
      columns: ParentImportColumnInspection[];
      mapping: ParentImportMapping;
    }
  | { ok: false; message: string }
> {
  const loaded = await loadSheet(buffer);

  if (loaded.ok === false) {
    return loaded;
  }

  const columns = readHeaders(loaded.sheet);

  if (columns.length === 0) {
    return { ok: false, message: "The sheet has no header row." };
  }

  const mapping = mappingInput ?? suggestedParentImportMapping(columns);
  const problem = mappingProblem(columns, mapping);

  if (problem) {
    return { ok: false, message: problem };
  }

  const rows: ParentImportRowInput[] = [];

  loaded.sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    const parsed = emptyRow(rowNumber);
    let any = false;

    for (const column of columns) {
      const target = mapping[String(column.index)] ?? "skip";
      const text = cellText(row.getCell(column.index));
      assignField(parsed, target, text);
      if (text && target !== "skip" && target !== "choose") {
        any = true;
      }
    }

    if (any) {
      rows.push(parsed);
    }
  });

  if (rows.length === 0) {
    return { ok: false, message: "The sheet has no data rows." };
  }

  if (rows.length > PARENT_IMPORT_MAX_ROWS) {
    return { ok: false, message: "The sheet has more than 2000 data rows." };
  }

  return { ok: true, rows, columns, mapping };
}
