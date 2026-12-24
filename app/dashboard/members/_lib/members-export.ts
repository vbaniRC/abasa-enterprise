/**
 * Members directory export helpers.
 * PDF is a print document. Excel is a real .xlsx workbook.
 * Club scope and filters are applied by the server action, not here.
 */

import ExcelJS from "exceljs";

import {
  membersExportMessages,
  type MembersExportLocale,
} from "@/app/dashboard/members/_lib/members-export-i18n";
import {
  MEMBERS_PRINT_DEFAULT_COLUMNS,
  membersPrintCell,
  membersPrintColumnLabel,
  membersPrintDateLabel,
  membersPrintUsesLandscape,
  type MembersPrintColumnId,
  type MembersPrintRow,
} from "@/app/dashboard/members/_lib/members-print-columns";
import {
  membersPrintGroupHeading,
  type MembersPrintGroupSection,
} from "@/app/dashboard/members/_lib/members-print-groups";

export const MEMBERS_EXPORT_COLUMNS = ["Name", "Email", "Phone", "Status"] as const;

export type MembersExportRow = {
  name: string;
  email: string;
  phone: string;
  status: "Active" | "Inactive";
};

export type { MembersPrintRow };

const FORMULA_PREFIX = /^[=+\-@|]/;
const TEXT_COLUMNS = new Set<MembersPrintColumnId>(["phone", "code"]);

const EXCEL_COLUMN_WIDTH: Record<MembersPrintColumnId, number> = {
  name: 32,
  email: 32,
  phone: 20,
  status: 20,
  joined: 14,
  code: 16,
  birthdate: 16,
  gender: 12,
  address: 36,
};

export function membersExportFilename(exportedOn: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exportedOn)) {
    throw new Error("Export date must be YYYY-MM-DD.");
  }
  return `ABASA_Members_${exportedOn}.xlsx`;
}

export function membersExportDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function memberExportName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.trim();
}

export function memberExportStatus(active: boolean): "Active" | "Inactive" {
  return active ? "Active" : "Inactive";
}

export function membersPrintProgramLabel(
  name: string | null | undefined,
  locale?: MembersExportLocale | string | null
): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || membersExportMessages(locale).allProgrammes;
}

export function membersPrintGroupLabel(
  name: string | null | undefined,
  locale?: MembersExportLocale | string | null
): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || membersExportMessages(locale).allGroups;
}

export function sanitizeMembersExportCell(value: string): string {
  if (!value) return value;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export function escapeMembersExportHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function asMembersPrintRow(row: MembersExportRow | MembersPrintRow): MembersPrintRow {
  return {
    name: row.name,
    email: row.email,
    phone: row.phone,
    status: row.status,
    joined: "joined" in row ? row.joined : "",
    code: "code" in row ? row.code : "",
    birthdate: "birthdate" in row ? row.birthdate : "",
    gender: "gender" in row ? row.gender : "",
    address: "address" in row ? row.address : "",
  };
}

function excelCellValue(
  row: MembersPrintRow,
  column: MembersPrintColumnId,
  locale?: MembersExportLocale | string | null
): string {
  const value = membersPrintCell(row, column, locale);
  // Phone and member code stay exact text. The @ format already blocks formulas.
  if (TEXT_COLUMNS.has(column)) return value;
  return sanitizeMembersExportCell(value);
}

export async function buildMembersExportWorkbook(
  rows: Array<MembersExportRow | MembersPrintRow>,
  columns: readonly MembersPrintColumnId[] = MEMBERS_PRINT_DEFAULT_COLUMNS,
  locale?: MembersExportLocale | string | null
): Promise<Uint8Array> {
  const selected =
    columns.length > 0 ? [...columns] : [...MEMBERS_PRINT_DEFAULT_COLUMNS];
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA";
  const sheet = workbook.addWorksheet("Members");
  sheet.columns = selected.map((column) => ({
    header: membersPrintColumnLabel(column, locale),
    key: column,
    width: EXCEL_COLUMN_WIDTH[column],
  }));
  sheet.getRow(1).font = { bold: true };

  for (const column of selected) {
    if (TEXT_COLUMNS.has(column)) {
      sheet.getColumn(column).numFmt = "@";
    }
  }

  for (const row of rows) {
    const printRow = asMembersPrintRow(row);
    const values: Record<string, string> = {};
    for (const column of selected) {
      values[column] = excelCellValue(printRow, column, locale);
    }
    const added = sheet.addRow(values);
    for (const column of selected) {
      if (TEXT_COLUMNS.has(column)) {
        added.getCell(column).numFmt = "@";
        added.getCell(column).value = values[column];
      }
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export function membersPrintPageSize(
  columns: readonly MembersPrintColumnId[]
): "A4 portrait" | "A4 landscape" {
  return membersPrintUsesLandscape(columns) ? "A4 landscape" : "A4 portrait";
}

export function membersPrintGroupStyles(): string {
  return `
    .members-print-group { margin: 0 0 18px; }
    .members-print-group-title {
      margin: 16px 0 8px;
      color: #0a4a32;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.04em;
      overflow-wrap: anywhere;
      word-break: break-word;
      break-after: avoid;
      page-break-after: avoid;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .members-print-group table {
      break-before: avoid;
      page-break-before: avoid;
    }
    .members-print-group thead,
    .members-print-group tbody tr:first-child {
      break-after: avoid;
      page-break-after: avoid;
    }
  `;
}

export function membersPrintStyles(
  columns: readonly MembersPrintColumnId[],
  locale?: MembersExportLocale | string | null
): string {
  const pageSize = membersPrintPageSize(columns);
  const brand = membersExportMessages(locale).brand;
  return `
    @page {
      size: ${pageSize};
      margin: 14mm 12mm 18mm;
      @bottom-left {
        content: "${brand}";
        font-family: Arial, sans-serif;
        font-size: 9px;
        color: #3f4a44;
      }
      @bottom-right {
        content: counter(page);
        font-family: Arial, sans-serif;
        font-size: 9px;
        color: #3f4a44;
      }
    }
    body { font-family: Arial, sans-serif; color: #14211b; margin: 0; }
    .members-print-brand {
      margin: 0 0 4px;
      color: #0a4a32;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    .members-print h1 { font-size: 22px; margin: 0 0 6px; color: #0a4a32; }
    .members-print-club { margin: 0 0 10px; font-size: 15px; font-weight: 700; }
    .members-print-meta { margin: 0 0 16px; }
    .members-print-meta div { display: flex; gap: 8px; margin: 0 0 2px; font-size: 12px; }
    .members-print-meta dt { font-weight: 700; min-width: 8.5rem; }
    .members-print-meta dd { margin: 0; }
    .members-print table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .members-print thead { display: table-header-group; }
    .members-print tr { break-inside: avoid; page-break-inside: avoid; }
    .members-print th, .members-print td {
      border-bottom: 1px solid #d5ddd8;
      padding: 7px 8px;
      text-align: left;
      font-size: 12px;
      vertical-align: top;
      overflow-wrap: anywhere;
      word-break: break-word;
      hyphens: auto;
    }
    .members-print th {
      font-size: 11px;
      letter-spacing: 0.03em;
      color: #0a4a32;
      background: #eef5f1;
    }
    .members-print-footer {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #d5ddd8;
      color: #3f4a44;
      font-size: 11px;
    }
    @media print {
      .members-print-footer { display: none; }
    }
  `;
}

export function buildMembersPrintHtml(input: {
  clubName: string;
  programName?: string | null;
  groupName?: string | null;
  exportedOn: string;
  rows: Array<MembersExportRow | MembersPrintRow>;
  columns?: readonly MembersPrintColumnId[];
  locale?: MembersExportLocale | string | null;
  groupSections?: readonly MembersPrintGroupSection[];
}): string {
  const messages = membersExportMessages(input.locale);
  const columns =
    input.columns && input.columns.length > 0
      ? input.columns
      : [...MEMBERS_PRINT_DEFAULT_COLUMNS];
  const clubName = escapeMembersExportHtml(input.clubName || "Club");
  const programName = escapeMembersExportHtml(
    membersPrintProgramLabel(input.programName, messages.locale)
  );
  const groupName = escapeMembersExportHtml(
    membersPrintGroupLabel(input.groupName, messages.locale)
  );
  const exportedOn = escapeMembersExportHtml(
    membersPrintDateLabel(input.exportedOn) || input.exportedOn
  );
  const totalMembers = String(input.rows.length);
  const header = columns
    .map(
      (column) =>
        `<th>${escapeMembersExportHtml(membersPrintColumnLabel(column, messages.locale))}</th>`
    )
    .join("");
  const renderRows = (rows: Array<MembersExportRow | MembersPrintRow>) =>
    rows
      .map((row) => {
        const printRow = asMembersPrintRow(row);
        const cells = columns
          .map((column) => {
            const value = membersPrintCell(printRow, column, messages.locale);
            return `<td>${escapeMembersExportHtml(value || "—")}</td>`;
          })
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("");
  const emptyRow = `<tr><td colspan="${columns.length}">${escapeMembersExportHtml(messages.emptyMembers)}</td></tr>`;
  const body = renderRows(input.rows);
  const groupSections = input.groupSections ?? [];
  const tables =
    groupSections.length > 0
      ? groupSections
          .map((section) => {
            const heading = escapeMembersExportHtml(
              membersPrintGroupHeading(section.name)
            );
            return `<section class="members-print-group">
    <h2 class="members-print-group-title">${heading}</h2>
    <table>
      <thead>
        <tr>${header}</tr>
      </thead>
      <tbody>
        ${renderRows(section.rows)}
      </tbody>
    </table>
  </section>`;
          })
          .join("\n  ")
      : `<table>
    <thead>
      <tr>${header}</tr>
    </thead>
    <tbody>
      ${body || emptyRow}
    </tbody>
  </table>`;
  const groupStyles =
    groupSections.length > 0 ? membersPrintGroupStyles() : "";

  return `<!DOCTYPE html>
<html lang="${messages.htmlLang}">
<head>
  <meta charset="utf-8" />
  <title>${clubName} — ${escapeMembersExportHtml(messages.documentTitleSuffix)}</title>
  <style>
    ${membersPrintStyles(columns, messages.locale)}${groupStyles}
  </style>
</head>
<body class="members-print">
  <p class="members-print-brand">${messages.brand}</p>
  <h1>${escapeMembersExportHtml(messages.reportTitle)}</h1>
  <dl class="members-print-meta">
    <div><dt>${escapeMembersExportHtml(messages.club)}</dt><dd>${clubName}</dd></div>
    <div><dt>${escapeMembersExportHtml(messages.programme)}</dt><dd>${programName}</dd></div>
    <div><dt>${escapeMembersExportHtml(messages.group)}</dt><dd>${groupName}</dd></div>
    <div><dt>${escapeMembersExportHtml(messages.reportDate)}</dt><dd>${exportedOn}</dd></div>
    <div><dt>${escapeMembersExportHtml(messages.totalMembers)}</dt><dd>${totalMembers}</dd></div>
  </dl>
  ${tables}
  <p class="members-print-footer">${messages.brand}</p>
</body>
</html>`;
}
