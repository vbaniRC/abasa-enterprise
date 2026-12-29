/**
 * Coaches directory export helpers.
 * PDF is a print document. Excel is a real .xlsx workbook.
 * Club scope and filters are applied by the server action, not here.
 */

import ExcelJS from "exceljs";

import {
  coachesExportMessages,
  type CoachesExportLocale,
} from "@/app/dashboard/coaches/_lib/coaches-export-i18n";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";
import {
  COACHES_PRINT_DEFAULT_COLUMNS,
  coachesPrintCell,
  coachesPrintColumnLabel,
  coachesPrintDateLabel,
  coachesPrintUsesLandscape,
  type CoachesPrintColumnId,
  type CoachesPrintRow,
} from "@/app/dashboard/coaches/_lib/coaches-print-columns";

const FORMULA_PREFIX = /^[=+\-@|]/;
const TEXT_COLUMNS = new Set<CoachesPrintColumnId>(["phone"]);

const EXCEL_COLUMN_WIDTH: Record<CoachesPrintColumnId, number> = {
  name: 32,
  email: 32,
  phone: 20,
  programs: 28,
  groups: 28,
  status: 14,
};

export function coachesExportFilename(exportedOn: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exportedOn)) {
    throw new Error("Export date must be YYYY-MM-DD.");
  }
  return `ABASA_Coaches_${exportedOn}.xlsx`;
}

export function coachesExportDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function coachExportName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.trim();
}

export function coachesPrintSearchLabel(
  search: string | null | undefined,
  locale?: CoachesExportLocale | string | null,
  terminology?: string | null
): string {
  const trimmed = search?.trim() ?? "";
  return trimmed || coachesExportMessages(locale, terminology).allCoaches;
}

export function sanitizeCoachesExportCell(value: string): string {
  if (!value) return value;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export function escapeCoachesExportHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function excelCellValue(
  row: CoachesPrintRow,
  column: CoachesPrintColumnId
): string {
  const value = coachesPrintCell(row, column);
  if (TEXT_COLUMNS.has(column)) return value;
  return sanitizeCoachesExportCell(value);
}

export async function buildCoachesExportWorkbook(
  rows: CoachesPrintRow[],
  columns: readonly CoachesPrintColumnId[] = COACHES_PRINT_DEFAULT_COLUMNS,
  locale?: CoachesExportLocale | string | null,
  terminology?: string | null
): Promise<Uint8Array> {
  const selected =
    columns.length > 0 ? [...columns] : [...COACHES_PRINT_DEFAULT_COLUMNS];
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA";
  const staff = resolveCoachTerminology(terminology, locale === "hr" ? "hr" : "en");
  const sheet = workbook.addWorksheet(staff.key === "coach" ? "Coaches" : staff.plural);
  sheet.columns = selected.map((column) => ({
    header: coachesPrintColumnLabel(column, locale),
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

export function coachesPrintPageSize(
  columns: readonly CoachesPrintColumnId[]
): "A4 portrait" | "A4 landscape" {
  return coachesPrintUsesLandscape(columns) ? "A4 landscape" : "A4 portrait";
}

export function coachesPrintStyles(
  columns: readonly CoachesPrintColumnId[],
  locale?: CoachesExportLocale | string | null
): string {
  const pageSize = coachesPrintPageSize(columns);
  const brand = coachesExportMessages(locale).brand;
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
    .coaches-print-brand {
      margin: 0 0 4px;
      color: #0a4a32;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    .coaches-print h1 { font-size: 22px; margin: 0 0 6px; color: #0a4a32; }
    .coaches-print-meta { margin: 0 0 16px; }
    .coaches-print-meta div { display: flex; gap: 8px; margin: 0 0 2px; font-size: 12px; }
    .coaches-print-meta dt { font-weight: 700; min-width: 8.5rem; }
    .coaches-print-meta dd { margin: 0; }
    .coaches-print table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .coaches-print thead { display: table-header-group; }
    .coaches-print tr { break-inside: avoid; page-break-inside: avoid; }
    .coaches-print th, .coaches-print td {
      border-bottom: 1px solid #d5ddd8;
      padding: 7px 8px;
      text-align: left;
      font-size: 12px;
      vertical-align: top;
      overflow-wrap: anywhere;
      word-break: break-word;
      hyphens: auto;
    }
    .coaches-print th {
      font-size: 11px;
      letter-spacing: 0.03em;
      color: #0a4a32;
      background: #eef5f1;
    }
    .coaches-print-footer {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #d5ddd8;
      color: #3f4a44;
      font-size: 11px;
    }
    @media print {
      .coaches-print-footer { display: none; }
    }
  `;
}

export function buildCoachesPrintHtml(input: {
  clubName: string;
  search?: string | null;
  exportedOn: string;
  rows: CoachesPrintRow[];
  columns?: readonly CoachesPrintColumnId[];
  locale?: CoachesExportLocale | string | null;
  terminology?: string | null;
}): string {
  const messages = coachesExportMessages(input.locale, input.terminology);
  const columns =
    input.columns && input.columns.length > 0
      ? input.columns
      : [...COACHES_PRINT_DEFAULT_COLUMNS];
  const clubName = escapeCoachesExportHtml(input.clubName || "Club");
  const searchLabel = escapeCoachesExportHtml(
    coachesPrintSearchLabel(input.search, messages.locale, input.terminology)
  );
  const exportedOn = escapeCoachesExportHtml(
    coachesPrintDateLabel(input.exportedOn) || input.exportedOn
  );
  const totalCoaches = String(input.rows.length);
  const header = columns
    .map(
      (column) =>
        `<th>${escapeCoachesExportHtml(coachesPrintColumnLabel(column, messages.locale))}</th>`
    )
    .join("");
  const body = input.rows
    .map((row) => {
      const cells = columns
        .map((column) => {
          const value = coachesPrintCell(row, column);
          return `<td>${escapeCoachesExportHtml(value || "—")}</td>`;
        })
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="${messages.htmlLang}">
<head>
  <meta charset="utf-8" />
  <title>${clubName} — ${escapeCoachesExportHtml(messages.documentTitleSuffix)}</title>
  <style>
    ${coachesPrintStyles(columns, messages.locale)}
  </style>
</head>
<body class="coaches-print">
  <p class="coaches-print-brand">${messages.brand}</p>
  <h1>${escapeCoachesExportHtml(messages.reportTitle)}</h1>
  <dl class="coaches-print-meta">
    <div><dt>${escapeCoachesExportHtml(messages.club)}</dt><dd>${clubName}</dd></div>
    <div><dt>${escapeCoachesExportHtml(messages.search)}</dt><dd>${searchLabel}</dd></div>
    <div><dt>${escapeCoachesExportHtml(messages.reportDate)}</dt><dd>${exportedOn}</dd></div>
    <div><dt>${escapeCoachesExportHtml(messages.totalCoaches)}</dt><dd>${totalCoaches}</dd></div>
  </dl>
  <table>
    <thead>
      <tr>${header}</tr>
    </thead>
    <tbody>
      ${body || `<tr><td colspan="${columns.length}">${escapeCoachesExportHtml(messages.emptyCoaches)}</td></tr>`}
    </tbody>
  </table>
  <p class="coaches-print-footer">${messages.brand}</p>
</body>
</html>`;
}
