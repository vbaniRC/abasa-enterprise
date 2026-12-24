/**
 * Parents directory export helpers.
 * PDF is a print document. Excel is a real .xlsx workbook.
 * Club scope and filters are applied by the server action, not here.
 */

import ExcelJS from "exceljs";

import {
  parentsExportMessages,
  type ParentsExportLocale,
} from "@/app/dashboard/parents/_lib/parents-export-i18n";
import {
  PARENTS_PRINT_DEFAULT_COLUMNS,
  parentsPrintCell,
  parentsPrintColumnLabel,
  parentsPrintDateLabel,
  parentsPrintUsesLandscape,
  type ParentsPrintColumnId,
  type ParentsPrintRow,
} from "@/app/dashboard/parents/_lib/parents-print-columns";

const FORMULA_PREFIX = /^[=+\-@|]/;
const TEXT_COLUMNS = new Set<ParentsPrintColumnId>(["phone"]);

const EXCEL_COLUMN_WIDTH: Record<ParentsPrintColumnId, number> = {
  name: 32,
  email: 32,
  phone: 20,
  children: 40,
  relationship: 36,
  created: 16,
};

export function parentsExportFilename(exportedOn: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exportedOn)) {
    throw new Error("Export date must be YYYY-MM-DD.");
  }
  return `ABASA_Parents_${exportedOn}.xlsx`;
}

export function parentsExportDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function parentExportName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.trim();
}

export function parentsDirectoryFilterLabel(
  search: string | null | undefined,
  member: string | null | undefined
): string {
  const parts: string[] = [];
  const query = search?.trim() ?? "";
  const linkedMember = member?.trim() ?? "";
  if (query) parts.push(query);
  if (linkedMember) parts.push(`Linked member: ${linkedMember}`);
  return parts.join(" · ");
}

export function parentsPrintSearchLabel(
  search: string | null | undefined,
  locale?: ParentsExportLocale | string | null
): string {
  const trimmed = search?.trim() ?? "";
  return trimmed || parentsExportMessages(locale).allParents;
}

export function sanitizeParentsExportCell(value: string): string {
  if (!value) return value;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export function escapeParentsExportHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function excelCellValue(
  row: ParentsPrintRow,
  column: ParentsPrintColumnId
): string {
  const value = parentsPrintCell(row, column);
  if (TEXT_COLUMNS.has(column)) return value;
  return sanitizeParentsExportCell(value);
}

export async function buildParentsExportWorkbook(
  rows: ParentsPrintRow[],
  columns: readonly ParentsPrintColumnId[] = PARENTS_PRINT_DEFAULT_COLUMNS,
  locale?: ParentsExportLocale | string | null
): Promise<Uint8Array> {
  const selected =
    columns.length > 0 ? [...columns] : [...PARENTS_PRINT_DEFAULT_COLUMNS];
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA";
  const sheet = workbook.addWorksheet("Parents");
  sheet.columns = selected.map((column) => ({
    header: parentsPrintColumnLabel(column, locale),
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
    const values: Record<string, string> = {};
    for (const column of selected) {
      values[column] = excelCellValue(row, column);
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

export function parentsPrintPageSize(
  columns: readonly ParentsPrintColumnId[]
): "A4 portrait" | "A4 landscape" {
  return parentsPrintUsesLandscape(columns) ? "A4 landscape" : "A4 portrait";
}

export function parentsPrintStyles(
  columns: readonly ParentsPrintColumnId[],
  locale?: ParentsExportLocale | string | null
): string {
  const pageSize = parentsPrintPageSize(columns);
  const brand = parentsExportMessages(locale).brand;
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
    .parents-print-brand {
      margin: 0 0 4px;
      color: #0a4a32;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    .parents-print h1 { font-size: 22px; margin: 0 0 6px; color: #0a4a32; }
    .parents-print-meta { margin: 0 0 16px; }
    .parents-print-meta div { display: flex; gap: 8px; margin: 0 0 2px; font-size: 12px; }
    .parents-print-meta dt { font-weight: 700; min-width: 8.5rem; }
    .parents-print-meta dd { margin: 0; }
    .parents-print table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .parents-print thead { display: table-header-group; }
    .parents-print tr { break-inside: avoid; page-break-inside: avoid; }
    .parents-print th, .parents-print td {
      border-bottom: 1px solid #d5ddd8;
      padding: 7px 8px;
      text-align: left;
      font-size: 12px;
      vertical-align: top;
      overflow-wrap: anywhere;
      word-break: break-word;
      hyphens: auto;
    }
    .parents-print th {
      font-size: 11px;
      letter-spacing: 0.03em;
      color: #0a4a32;
      background: #eef5f1;
    }
    .parents-print-footer {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #d5ddd8;
      color: #3f4a44;
      font-size: 11px;
    }
    @media print {
      .parents-print-footer { display: none; }
    }
  `;
}

export function buildParentsPrintHtml(input: {
  clubName: string;
  search?: string | null;
  exportedOn: string;
  rows: ParentsPrintRow[];
  columns?: readonly ParentsPrintColumnId[];
  locale?: ParentsExportLocale | string | null;
}): string {
  const messages = parentsExportMessages(input.locale);
  const columns =
    input.columns && input.columns.length > 0
      ? input.columns
      : [...PARENTS_PRINT_DEFAULT_COLUMNS];
  const clubName = escapeParentsExportHtml(input.clubName || "Club");
  const searchLabel = escapeParentsExportHtml(
    parentsPrintSearchLabel(input.search, messages.locale)
  );
  const exportedOn = escapeParentsExportHtml(
    parentsPrintDateLabel(input.exportedOn) || input.exportedOn
  );
  const totalParents = String(input.rows.length);
  const header = columns
    .map(
      (column) =>
        `<th>${escapeParentsExportHtml(parentsPrintColumnLabel(column, messages.locale))}</th>`
    )
    .join("");
  const body = input.rows
    .map((row) => {
      const cells = columns
        .map((column) => {
          const value = parentsPrintCell(row, column);
          return `<td>${escapeParentsExportHtml(value || "—")}</td>`;
        })
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="${messages.htmlLang}">
<head>
  <meta charset="utf-8" />
  <title>${clubName} — ${escapeParentsExportHtml(messages.documentTitleSuffix)}</title>
  <style>
    ${parentsPrintStyles(columns, messages.locale)}
  </style>
</head>
<body class="parents-print">
  <p class="parents-print-brand">${messages.brand}</p>
  <h1>${escapeParentsExportHtml(messages.reportTitle)}</h1>
  <dl class="parents-print-meta">
    <div><dt>${escapeParentsExportHtml(messages.club)}</dt><dd>${clubName}</dd></div>
    <div><dt>${escapeParentsExportHtml(messages.search)}</dt><dd>${searchLabel}</dd></div>
    <div><dt>${escapeParentsExportHtml(messages.reportDate)}</dt><dd>${exportedOn}</dd></div>
    <div><dt>${escapeParentsExportHtml(messages.totalParents)}</dt><dd>${totalParents}</dd></div>
  </dl>
  <table>
    <thead>
      <tr>${header}</tr>
    </thead>
    <tbody>
      ${body || `<tr><td colspan="${columns.length}">${escapeParentsExportHtml(messages.emptyParents)}</td></tr>`}
    </tbody>
  </table>
  <p class="parents-print-footer">${messages.brand}</p>
</body>
</html>`;
}
