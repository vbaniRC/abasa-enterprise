/**
 * C6 Excel export. Workbooks are real .xlsx files built from the shared
 * report document. User-controlled text is neutralized before it is written.
 */

import ExcelJS from "exceljs";

import {
  safeExcelMoney,
  sanitizeReportText,
  type CoachReportDocument,
  type ReportCell,
} from "@/app/dashboard/coaches/_lib/coach-reports";
import { coachReportMessages } from "@/app/dashboard/coaches/_lib/coach-reports-i18n";

function excelDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function writeCell(
  cell: ExcelJS.Cell,
  value: ReportCell | undefined,
  kind: "text" | "number" | "date" | "money"
) {
  if (!value) {
    cell.value = "";
    return;
  }
  if (kind === "number" && typeof value.number === "number" && Number.isFinite(value.number)) {
    cell.value = value.number;
    cell.numFmt = "0";
    return;
  }
  if (kind === "date" && value.date) {
    const date = excelDate(value.date);
    if (date) {
      cell.value = date;
      cell.numFmt = "yyyy-mm-dd";
      return;
    }
  }
  if (kind === "money") {
    const money = safeExcelMoney(value.moneyMinor ?? null);
    if (typeof money === "number") {
      cell.value = money;
      cell.numFmt = "0";
      return;
    }
    cell.value = sanitizeReportText(money ?? value.text);
    cell.numFmt = "@";
    return;
  }
  cell.value = sanitizeReportText(value.text);
  cell.numFmt = "@";
}

export async function buildCoachReportWorkbook(
  document: CoachReportDocument,
  locale?: string | null,
  terminology?: string | null
): Promise<Uint8Array> {
  const copy = coachReportMessages(locale, terminology);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA";
  workbook.created = new Date(document.generatedAt);

  const cover = workbook.addWorksheet("Report");
  cover.columns = [
    { header: copy.organization, key: "label", width: 36 },
    { header: document.clubName, key: "value", width: 64 },
  ];
  cover.getRow(1).font = { bold: true };
  const coverRows = [
    [copy.organization, document.clubName],
    [document.title, document.banner || document.classification],
    [copy.period, document.periodLabel],
    [copy.timeZone, document.timeZone],
    [copy.generatedAt, document.generatedAt],
    ...document.summary.map((item) => [item.label, item.value]),
    ...document.notes.map((note) => [copy.summary, note]),
  ];
  if (document.emptyMessage) {
    coverRows.push([copy.summary, document.emptyMessage]);
  }
  for (const [label, value] of coverRows) {
    const row = cover.addRow({
      label: sanitizeReportText(label),
      value: sanitizeReportText(value),
    });
    row.getCell(1).numFmt = "@";
    row.getCell(2).numFmt = "@";
  }
  cover.views = [{ state: "frozen", ySplit: 1 }];
  cover.autoFilter = { from: "A1", to: "B1" };

  for (const table of document.tables) {
    const sheet = workbook.addWorksheet(table.name.slice(0, 31));
    sheet.columns = table.columns.map((column) => ({
      header:
        column.kind === "money"
          ? `${column.label} (${copy.minorUnits})`
          : column.label,
      key: column.key,
      width: Math.min(42, Math.max(16, column.label.length + 4)),
    }));
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    if (table.columns.length > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: table.columns.length },
      };
    }
    for (const row of table.rows) {
      const added = sheet.addRow({});
      table.columns.forEach((column, index) => {
        writeCell(added.getCell(index + 1), row[column.key], column.kind);
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
