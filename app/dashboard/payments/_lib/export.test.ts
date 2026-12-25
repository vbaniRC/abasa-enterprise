import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildPaymentsExportWorkbook,
  buildPaymentsPrintHtml,
  paymentsExportFilename,
} from "./export";

describe("membership payments export", () => {
  it("builds Excel and print HTML", async () => {
    assert.equal(
      paymentsExportFilename("2026-12-25"),
      "ABASA_Membership_Payments_2026-12-25.xlsx"
    );
    const rows = [
      {
        memberName: "Ana Kovac",
        period: "2026-12",
        status: "OPEN",
        currency: "EUR",
        grossMinor: 9000,
        allocatedMinor: 0,
        outstandingMinor: 9000,
      },
    ];
    const workbook = await buildPaymentsExportWorkbook(rows, "en");
    assert.ok(workbook.length > 100);
    const html = buildPaymentsPrintHtml({
      clubName: "Isolated Club",
      periodLabel: "2026-12",
      currency: "EUR",
      exportedOn: "2026-12-25",
      totals: {
        chargedMinor: 9000,
        collectedMinor: 0,
        outstandingMinor: 9000,
        overdueMinor: 0,
      },
      rows,
    });
    assert.match(html, /Ana Kovac/);
    assert.match(html, /Membership Payments/);
  });
});
