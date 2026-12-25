import { NextResponse } from "next/server";

import {
  isPaymentsFailure,
  loadPaymentsDashboard,
} from "@/app/dashboard/payments/_lib/data";
import {
  buildPaymentsExportWorkbook,
  paymentsExportFilename,
} from "@/app/dashboard/payments/_lib/export";

export const dynamic = "force-dynamic";

export async function GET() {
  const dashboard = await loadPaymentsDashboard();
  if (isPaymentsFailure(dashboard)) {
    return NextResponse.json({ error: dashboard.message }, { status: 403 });
  }

  const exportedOn = new Date().toISOString().slice(0, 10);
  const bytes = await buildPaymentsExportWorkbook(
    dashboard.charges.map((charge) => ({
      memberName: charge.member_name,
      period: "Current",
      status: charge.status,
      currency: charge.currency,
      grossMinor: Number(charge.gross_amount_minor),
      allocatedMinor: Number(charge.allocated_minor),
      outstandingMinor:
        Number(charge.gross_amount_minor) - Number(charge.allocated_minor),
    })),
    dashboard.locale
  );

  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${paymentsExportFilename(exportedOn)}"`,
    },
  });
}
