import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  FinancialIndicator,
  PaymentsEmptyState,
  VatNotice,
} from "@/app/dashboard/payments/_components/payments-ui";
import {
  isPaymentsFailure,
  loadPaymentsDashboard,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";
import {
  MEMBERSHIP_PAYMENTS_PREPARED_MESSAGE,
  readMembershipPaymentsWritesEnabled,
} from "@/app/dashboard/payments/_lib/gate";
import { VAT_LEGAL_DISCLAIMER } from "@/app/dashboard/payments/_lib/vat";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PaymentsPage() {
  const dashboard = await loadPaymentsDashboard();
  const writesEnabled = readMembershipPaymentsWritesEnabled();
  const vatNeedsConfirmation = !isPaymentsFailure(dashboard) && !dashboard.vat?.confirmed;

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Membership Payments"
      description="Club-scoped membership billing, collections, and outstanding balances."
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
          <Link href="/dashboard/payments/billing" className={`${ui.btnPrimary} w-full sm:w-auto`}>
            Billing
          </Link>
          <Link href="/dashboard/payments/record" className={`${ui.btnSecondary} w-full sm:w-auto`}>
            Record payment
          </Link>
        </div>
      }
    >
      {!writesEnabled ? (
        <ModuleAlert>{MEMBERSHIP_PAYMENTS_PREPARED_MESSAGE}</ModuleAlert>
      ) : null}

      {isPaymentsFailure(dashboard) ? (
        <ModuleAlert tone="warning">{dashboard.message}</ModuleAlert>
      ) : (
        <>
          <VatNotice
            message={dashboard.suggestion.message}
            disclaimer={VAT_LEGAL_DISCLAIMER}
            tone={vatNeedsConfirmation ? "warning" : "info"}
          />

          {dashboard.dashboards.length === 0 ? (
            <ModuleCard title="Financial indicators">
              <PaymentsEmptyState
                title="No financial report data"
                message="No membership charges or payments are recorded for this club yet. Totals appear here after charges or payments exist."
                actionHref="/dashboard/payments/billing"
                actionLabel="Open billing preview"
              />
            </ModuleCard>
          ) : (
            dashboard.dashboards.map((row) => (
              <ModuleCard
                key={row.currency}
                title={`Financial indicators · ${row.currency}`}
                description="Totals are never combined across currencies."
              >
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  <FinancialIndicator
                    label="Total charged"
                    value={formatMoney(row.totalChargedMinor, row.currency, dashboard.locale)}
                  />
                  <FinancialIndicator
                    label="Total collected"
                    value={formatMoney(row.totalCollectedMinor, row.currency, dashboard.locale)}
                  />
                  <FinancialIndicator
                    label="Outstanding balance"
                    value={formatMoney(row.outstandingMinor, row.currency, dashboard.locale)}
                  />
                  <FinancialIndicator
                    label="Overdue balance"
                    value={formatMoney(row.overdueMinor, row.currency, dashboard.locale)}
                  />
                  <FinancialIndicator
                    label="Collection rate"
                    value={
                      row.collectionRateBps === null
                        ? "—"
                        : `${(row.collectionRateBps / 100).toFixed(2)}%`
                    }
                  />
                  <FinancialIndicator
                    label="VAT summary"
                    value={formatMoney(row.vatMinor, row.currency, dashboard.locale)}
                  />
                </div>
              </ModuleCard>
            ))
          )}

          <ModuleCard title="Reports and configuration">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link href="/dashboard/payments/settings" className={ui.link}>
                Club VAT and currency
              </Link>
              <Link href="/dashboard/payments/print" className={ui.link}>
                Print / PDF
              </Link>
              <Link href="/dashboard/payments/export" className={ui.link}>
                Excel export
              </Link>
            </div>
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
