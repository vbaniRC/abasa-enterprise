import {
  isPaymentsFailure,
  loadPaymentsDashboard,
} from "@/app/dashboard/payments/_lib/data";
import { buildPaymentsPrintHtml } from "@/app/dashboard/payments/_lib/export";

export const dynamic = "force-dynamic";

export default async function PaymentsPrintPage() {
  const dashboard = await loadPaymentsDashboard();
  if (isPaymentsFailure(dashboard)) {
    return (
      <main className="min-h-screen bg-background px-4 py-8 text-content">
        <p className="text-sm leading-6 text-content-muted">{dashboard.message}</p>
      </main>
    );
  }

  const sections =
    dashboard.dashboards.length > 0
      ? dashboard.dashboards
      : [
          {
            currency: dashboard.currency,
            totalChargedMinor: 0,
            totalCollectedMinor: 0,
            outstandingMinor: 0,
            overdueMinor: 0,
          },
        ];

  const html = sections
    .map((totals) =>
      buildPaymentsPrintHtml({
        clubName: dashboard.clubName,
        periodLabel: "All periods",
        currency: totals.currency,
        exportedOn: new Date().toISOString().slice(0, 10),
        totals: {
          chargedMinor: totals.totalChargedMinor,
          collectedMinor: totals.totalCollectedMinor,
          outstandingMinor: totals.outstandingMinor,
          overdueMinor: totals.overdueMinor,
        },
        rows: dashboard.charges
          .filter((charge) => charge.currency === totals.currency)
          .map((charge) => ({
            memberName: charge.member_name,
            period: "Current",
            status: charge.status,
            currency: charge.currency,
            grossMinor: Number(charge.gross_amount_minor),
            allocatedMinor: Number(charge.allocated_minor),
            outstandingMinor:
              Number(charge.gross_amount_minor) - Number(charge.allocated_minor),
          })),
        locale: dashboard.locale,
      })
    )
    .join("<hr />");

  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
