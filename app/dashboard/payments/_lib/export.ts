import ExcelJS from "exceljs";

import { formatMoney } from "@/app/dashboard/payments/_lib/money";
import {
  paymentsExportMessages,
  type PaymentsExportLocale,
} from "@/app/dashboard/payments/_lib/i18n";

export type PaymentsExportRow = {
  memberName: string;
  period: string;
  status: string;
  currency: string;
  grossMinor: number;
  allocatedMinor: number;
  outstandingMinor: number;
};

export function paymentsExportFilename(exportedOn: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exportedOn)) {
    throw new Error("Export date must be YYYY-MM-DD.");
  }
  return `ABASA_Membership_Payments_${exportedOn}.xlsx`;
}

export async function buildPaymentsExportWorkbook(
  rows: readonly PaymentsExportRow[],
  locale?: PaymentsExportLocale | string | null
): Promise<Buffer> {
  const messages = paymentsExportMessages(locale);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(messages.reportTitle);
  sheet.columns = [
    { header: messages.member, key: "member", width: 32 },
    { header: messages.period, key: "period", width: 18 },
    { header: messages.status, key: "status", width: 18 },
    { header: messages.currency, key: "currency", width: 12 },
    { header: messages.totalCharged, key: "charged", width: 18 },
    { header: messages.totalCollected, key: "collected", width: 18 },
    { header: messages.outstanding, key: "outstanding", width: 20 },
  ];

  for (const row of rows) {
    sheet.addRow({
      member: row.memberName,
      period: row.period,
      status: row.status,
      currency: row.currency,
      charged: formatMoney(row.grossMinor, row.currency, messages.locale),
      collected: formatMoney(row.allocatedMinor, row.currency, messages.locale),
      outstanding: formatMoney(row.outstandingMinor, row.currency, messages.locale),
    });
  }

  const bytes = await workbook.xlsx.writeBuffer();
  return Buffer.from(bytes);
}

export function escapePaymentsHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildPaymentsPrintHtml(input: {
  clubName: string;
  periodLabel: string;
  currency: string;
  exportedOn: string;
  totals: {
    chargedMinor: number;
    collectedMinor: number;
    outstandingMinor: number;
    overdueMinor: number;
  };
  rows: readonly PaymentsExportRow[];
  locale?: PaymentsExportLocale | string | null;
}): string {
  const messages = paymentsExportMessages(input.locale);
  const body = input.rows
    .map(
      (row) => `<tr>
        <td>${escapePaymentsHtml(row.memberName)}</td>
        <td>${escapePaymentsHtml(row.period)}</td>
        <td>${escapePaymentsHtml(row.status)}</td>
        <td>${escapePaymentsHtml(formatMoney(row.grossMinor, row.currency, messages.locale))}</td>
        <td>${escapePaymentsHtml(formatMoney(row.outstandingMinor, row.currency, messages.locale))}</td>
      </tr>`
    )
    .join("");

  return `<!doctype html>
<html lang="${messages.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <title>${escapePaymentsHtml(input.clubName)} — ${messages.reportTitle}</title>
    <style>
      body { font-family: Arial, sans-serif; color: #14211b; margin: 24px; }
      h1 { color: #0a4a32; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border-bottom: 1px solid #d5ddd8; padding: 8px; text-align: left; }
    </style>
  </head>
  <body>
    <p>${messages.brand}</p>
    <h1>${messages.reportTitle}</h1>
    <p>${messages.club}: ${escapePaymentsHtml(input.clubName)}</p>
    <p>${messages.period}: ${escapePaymentsHtml(input.periodLabel)}</p>
    <p>${messages.currency}: ${escapePaymentsHtml(input.currency)}</p>
    <p>${messages.totalCharged}: ${escapePaymentsHtml(formatMoney(input.totals.chargedMinor, input.currency, messages.locale))}</p>
    <p>${messages.totalCollected}: ${escapePaymentsHtml(formatMoney(input.totals.collectedMinor, input.currency, messages.locale))}</p>
    <p>${messages.outstanding}: ${escapePaymentsHtml(formatMoney(input.totals.outstandingMinor, input.currency, messages.locale))}</p>
    <p>${messages.overdue}: ${escapePaymentsHtml(formatMoney(input.totals.overdueMinor, input.currency, messages.locale))}</p>
    <table>
      <thead>
        <tr>
          <th>${messages.member}</th>
          <th>${messages.period}</th>
          <th>${messages.status}</th>
          <th>${messages.totalCharged}</th>
          <th>${messages.outstanding}</th>
        </tr>
      </thead>
      <tbody>
        ${body || `<tr><td colspan="5">${messages.empty}</td></tr>`}
      </tbody>
    </table>
  </body>
</html>`;
}
