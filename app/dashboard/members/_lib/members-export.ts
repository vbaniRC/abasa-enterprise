/**
 * Members directory export helpers.
 * PDF is a print document. Excel is a real .xlsx workbook.
 * Club scope and filters are applied by the server action, not here.
 */

import ExcelJS from "exceljs";

export const MEMBERS_EXPORT_COLUMNS = ["Name", "Email", "Phone", "Status"] as const;

export type MembersExportRow = {
  name: string;
  email: string;
  phone: string;
  status: "Active" | "Inactive";
};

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
  return trimmed || "All Programs";
}

export function membersPrintGroupLabel(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed || "All Groups";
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

export function buildMembersPrintHtml(input: {
  clubName: string;
  programName?: string | null;
  groupName?: string | null;
  exportedOn: string;
  rows: MembersExportRow[];
}): string {
  const clubName = escapeMembersExportHtml(input.clubName || "Club");
  const programName = escapeMembersExportHtml(membersPrintProgramLabel(input.programName));
  const groupName = escapeMembersExportHtml(membersPrintGroupLabel(input.groupName));
  const exportedOn = escapeMembersExportHtml(input.exportedOn);
  const totalMembers = String(input.rows.length);
  const body = input.rows
    .map((row) => {
      const cells = [row.name, row.email, row.phone, row.status]
        .map((value) => `<td>${escapeMembersExportHtml(value || "—")}</td>`)
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${clubName} members</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body { font-family: Arial, sans-serif; color: #111; margin: 0; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    dl { margin: 0 0 16px; }
    dl div { display: flex; gap: 8px; margin: 0 0 2px; font-size: 12px; }
    dt { font-weight: 700; min-width: 7.5rem; }
    dd { margin: 0; }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border-bottom: 1px solid #ccc; padding: 6px 8px; text-align: left; font-size: 12px; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  </style>
</head>
<body>
  <h1>Members</h1>
  <dl>
    <div><dt>Club</dt><dd>${clubName}</dd></div>
    <div><dt>Program</dt><dd>${programName}</dd></div>
    <div><dt>Group</dt><dd>${groupName}</dd></div>
    <div><dt>Date</dt><dd>${exportedOn}</dd></div>
    <div><dt>Total Members</dt><dd>${totalMembers}</dd></div>
  </dl>
  <table>
    <thead>
      <tr><th>Name</th><th>Email</th><th>Phone</th><th>Status</th></tr>
    </thead>
    <tbody>
      ${body || `<tr><td colspan="4">No members match the current filters.</td></tr>`}
    </tbody>
  </table>
</body>
</html>`;
}
