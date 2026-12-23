import ExcelJS from "exceljs";

import type { ParentImportRowInput } from "./parent-import-plan";

export const PARENT_IMPORT_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const PARENT_IMPORT_MAX_ROWS = 2000;

const HEADER_ALIASES: Record<string, keyof Omit<ParentImportRowInput, "rowNumber">> = {
  "first name": "childFirstName",
  ime: "childFirstName",
  "last name": "childLastName",
  prezime: "childLastName",
  "full name": "childFullName",
  "ime i prezime": "childFullName",
  "child full name": "childFullName",
  email: "childEmail",
  "external code": "childExternalCode",
  sifra: "childExternalCode",
  šifra: "childExternalCode",
  oib: "childOib",
  "parent 1 full name": "parent1FullName",
  "parent 1 email": "parent1Email",
  "parent 1 phone": "parent1Phone",
  "parent 1 relationship": "parent1Relationship",
  "parent 2 full name": "parent2FullName",
  "parent 2 email": "parent2Email",
  "parent 2 phone": "parent2Phone",
  "parent 2 relationship": "parent2Relationship",
};

function normalizeHeader(value: string) {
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
    childExternalCode: "",
    childOib: "",
    parent1FullName: "",
    parent1Email: "",
    parent1Phone: "",
    parent1Relationship: "",
    parent2FullName: "",
    parent2Email: "",
    parent2Phone: "",
    parent2Relationship: "",
  };
}

export async function parseParentImportWorkbook(buffer: Uint8Array): Promise<
  | { ok: true; rows: ParentImportRowInput[] }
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
    // exceljs typings require Buffer
    await workbook.xlsx.load(Buffer.from(buffer) as never);
  } catch {
    return { ok: false, message: "The file is not a readable Excel workbook." };
  }

  const sheet = workbook.worksheets[0];

  if (!sheet) {
    return { ok: false, message: "The workbook has no sheet." };
  }

  const headerRow = sheet.getRow(1);
  const columns = new Map<number, keyof Omit<ParentImportRowInput, "rowNumber">>();

  headerRow.eachCell((cell, columnNumber) => {
    const field = HEADER_ALIASES[normalizeHeader(cellText(cell))];
    if (field) {
      columns.set(columnNumber, field);
    }
  });

  const fields = new Set(columns.values());
  const hasChild =
    fields.has("childFullName") ||
    (fields.has("childFirstName") && fields.has("childLastName")) ||
    fields.has("childExternalCode") ||
    fields.has("childOib");
  const hasParent =
    fields.has("parent1FullName") ||
    fields.has("parent1Email") ||
    fields.has("parent1Phone") ||
    fields.has("parent2FullName");

  if (!hasChild || !hasParent) {
    return {
      ok: false,
      message:
        "The sheet needs a child name or code column and Parent 1 or Parent 2 columns.",
    };
  }

  const rows: ParentImportRowInput[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    const parsed = emptyRow(rowNumber);
    let any = false;

    columns.forEach((field, columnNumber) => {
      const text = cellText(row.getCell(columnNumber));
      parsed[field] = text;
      if (text) {
        any = true;
      }
    });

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

  return { ok: true, rows };
}
