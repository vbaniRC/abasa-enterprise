import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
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

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Membership Payments"
      description="Club-scoped membership billing, collections, and outstanding balances."
      action={
        <div className="flex flex-wrap gap-3">
          <Link href="/dashboard/payments/billing" className={ui.btnPrimary}>
            Billing
          </Link>
          <Link href="/dashboard/payments/record" className={ui.btnSecondary}>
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
          <ModuleCard title="VAT notice" description={VAT_LEGAL_DISCLAIMER}>
            <p className="text-sm text-content-muted">{dashboard.suggestion.message}</p>
          </ModuleCard>

          {dashboard.dashboards.length === 0 ? (
            <ModuleCard title="Financial indicators">
              <p className="text-sm text-content-muted">
                No membership charges or payments are recorded for this club yet.
              </p>
            </ModuleCard>
          ) : (
            dashboard.dashboards.map((row) => (
              <ModuleCard
                key={row.currency}
                title={`Financial indicators · ${row.currency}`}
                description="Totals are never combined across currencies."
              >
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Indicator label="Total charged" value={formatMoney(row.totalChargedMinor, row.currency)} />
                  <Indicator label="Total collected" value={formatMoney(row.totalCollectedMinor, row.currency)} />
                  <Indicator label="Outstanding balance" value={formatMoney(row.outstandingMinor, row.currency)} />
                  <Indicator label="Overdue balance" value={formatMoney(row.overdueMinor, row.currency)} />
                  <Indicator
                    label="Collection rate"
                    value={
                      row.collectionRateBps === null
                        ? "—"
                        : `${(row.collectionRateBps / 100).toFixed(2)}%`
                    }
                  />
                  <Indicator label="VAT summary" value={formatMoney(row.vatMinor, row.currency)} />
                </div>
              </ModuleCard>
            ))
          )}

          <ModuleCard title="Reports and configuration">
            <div className="flex flex-wrap gap-3">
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

function Indicator({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-panel bg-panel-inset p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="mt-2 text-xl font-semibold text-heading">{value}</p>
    </div>
  );
}
