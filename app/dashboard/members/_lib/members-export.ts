/**
 * Members directory export helpers.
 * PDF is a print document. Excel is a real .xlsx workbook.
 * Club scope and filters are applied by the server action, not here.
 */

import ExcelJS from "exceljs";

import {
  MEMBERS_PRINT_DEFAULT_COLUMNS,
  membersPrintCell,
  membersPrintColumnLabel,
  membersPrintUsesLandscape,
  type MembersPrintColumnId,
  type MembersPrintRow,
} from "@/app/dashboard/members/_lib/members-print-columns";

export const MEMBERS_EXPORT_COLUMNS = ["Name", "Email", "Phone", "Status"] as const;

export type MembersExportRow = {
  name: string;
  email: string;
  phone: string;
  status: "Active" | "Inactive";
};

export type { MembersPrintRow };

const FORMULA_PREFIX = /^[=+\-@|]/;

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

export function membersPrintProgramLabel(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || "Svi programi";
}

export function membersPrintGroupLabel(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || "Sve grupe";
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

export async function buildMembersExportWorkbook(
  rows: MembersExportRow[]
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA Enterprise";
  const sheet = workbook.addWorksheet("Members");
  sheet.columns = [
    { header: "Name", key: "name", width: 32 },
    { header: "Email", key: "email", width: 32 },
    { header: "Phone", key: "phone", width: 20 },
    { header: "Status", key: "status", width: 14 },
  ];
  sheet.getRow(1).font = { bold: true };

  sheet.getColumn("phone").numFmt = "@";

  for (const row of rows) {
    const added = sheet.addRow({
      name: sanitizeMembersExportCell(row.name),
      email: sanitizeMembersExportCell(row.email),
      phone: row.phone,
      status: row.status,
    });
    added.getCell("phone").numFmt = "@";
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export function membersPrintPageSize(
  columns: readonly MembersPrintColumnId[]
): "A4 portrait" | "A4 landscape" {
  return membersPrintUsesLandscape(columns) ? "A4 landscape" : "A4 portrait";
}

export function membersPrintStyles(
  columns: readonly MembersPrintColumnId[]
): string {
  const pageSize = membersPrintPageSize(columns);
  return `
    @page {
      size: ${pageSize};
      margin: 14mm 12mm 18mm;
      @bottom-left {
        content: "ABASA Enterprise";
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

export function buildMembersPrintHtml(input: {
  clubName: string;
  programName?: string | null;
  groupName?: string | null;
  exportedOn: string;
  rows: Array<MembersExportRow | MembersPrintRow>;
  columns?: readonly MembersPrintColumnId[];
}): string {
  const columns =
    input.columns && input.columns.length > 0
      ? input.columns
      : [...MEMBERS_PRINT_DEFAULT_COLUMNS];
  const clubName = escapeMembersExportHtml(input.clubName || "Club");
  const programName = escapeMembersExportHtml(membersPrintProgramLabel(input.programName));
  const groupName = escapeMembersExportHtml(membersPrintGroupLabel(input.groupName));
  const exportedOn = escapeMembersExportHtml(input.exportedOn);
  const totalMembers = String(input.rows.length);
  const header = columns
    .map((column) => `<th>${escapeMembersExportHtml(membersPrintColumnLabel(column))}</th>`)
    .join("");
  const body = input.rows
    .map((row) => {
      const printRow = asMembersPrintRow(row);
      const cells = columns
        .map((column) => {
          const value = membersPrintCell(printRow, column);
          return `<td>${escapeMembersExportHtml(value || "—")}</td>`;
        })
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="hr">
<head>
  <meta charset="utf-8" />
  <title>${clubName} — popis članova</title>
  <style>
    ${membersPrintStyles(columns)}
  </style>
</head>
<body class="members-print">
  <p class="members-print-brand">ABASA Enterprise</p>
  <h1>POPIS ČLANOVA</h1>
  <p class="members-print-club">${clubName}</p>
  <dl class="members-print-meta">
    <div><dt>Program</dt><dd>${programName}</dd></div>
    <div><dt>Grupa</dt><dd>${groupName}</dd></div>
    <div><dt>Datum izrade</dt><dd>${exportedOn}</dd></div>
    <div><dt>Ukupno članova</dt><dd>${totalMembers}</dd></div>
  </dl>
  <table>
    <thead>
      <tr>${header}</tr>
    </thead>
    <tbody>
      ${body || `<tr><td colspan="${columns.length}">Nema članova koji odgovaraju trenutačnim filtrima.</td></tr>`}
    </tbody>
  </table>
  <p class="members-print-footer">ABASA Enterprise</p>
</body>
</html>`;
}
