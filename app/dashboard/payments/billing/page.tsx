import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  FinancialIndicator,
  PaymentsEmptyState,
} from "@/app/dashboard/payments/_components/payments-ui";
import { generateMembershipChargesAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadBillingPreview,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";
import type { BillingFrequency } from "@/app/dashboard/payments/_lib/pricing";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams?: { frequency?: string; date?: string };
};

export default async function BillingPage({ searchParams }: PageProps) {
  const frequency = (searchParams?.frequency ?? "monthly") as BillingFrequency;
  const anchorDate = searchParams?.date ?? new Date().toISOString().slice(0, 10);
  const loaded = await loadBillingPreview(frequency, anchorDate);

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Billing preview"
      description="Review membership charges before any financial records are created."
      backHref="/dashboard/payments"
    >
      <ModuleCard title="Period">
        <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" method="get">
          <label className={ui.label}>
            Frequency
            <select name="frequency" className={ui.input} defaultValue={frequency}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annually">Annually</option>
              <option value="one_time">One-time</option>
            </select>
          </label>
          <div>
            <label className={ui.label} htmlFor="billing-anchor-date">
              Anchor date
            </label>
            <PaymentsDateField
              id="billing-anchor-date"
              name="date"
              defaultValue={anchorDate}
            />
          </div>
          <div className="flex items-end">
            <button className={`${ui.btnSecondary} w-full sm:w-auto`} type="submit">
              Preview
            </button>
          </div>
        </form>
      </ModuleCard>

      {isPaymentsFailure(loaded) ? (
        <ModuleAlert tone="warning">{loaded.message}</ModuleAlert>
      ) : (
        <>
          <ModuleCard title={`${loaded.clubName} · ${loaded.preview.periodKey}`}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <FinancialIndicator label="Members considered" value={String(loaded.preview.membersConsidered)} />
              <FinancialIndicator label="Billable" value={String(loaded.preview.billableMembers)} />
              <FinancialIndicator label="Exempt" value={String(loaded.preview.exemptMembers)} />
              <FinancialIndicator label="Review" value={String(loaded.preview.reviewMembers)} />
              <FinancialIndicator label="Missing price" value={String(loaded.preview.missingPriceWarnings)} />
              <FinancialIndicator
                label="Net"
                value={
                  loaded.preview.currency
                    ? formatMoney(loaded.preview.totalNetMinor, loaded.preview.currency, loaded.locale)
                    : "—"
                }
              />
              <FinancialIndicator
                label="VAT"
                value={
                  loaded.preview.currency
                    ? formatMoney(loaded.preview.totalVatMinor, loaded.preview.currency, loaded.locale)
                    : "—"
                }
              />
              <FinancialIndicator
                label="Gross"
                value={
                  loaded.preview.currency
                    ? formatMoney(loaded.preview.totalGrossMinor, loaded.preview.currency, loaded.locale)
                    : "—"
                }
              />
            </div>
            {loaded.preview.validationErrors.length > 0 ? (
              <div className="mt-4 space-y-2" role="alert">
                {loaded.preview.validationErrors.map((error) => (
                  <p key={error} className="text-sm leading-6 text-warning">
                    {error}
                  </p>
                ))}
              </div>
            ) : null}
          </ModuleCard>

          <ModuleCard title="Preview lines">
            {loaded.preview.lines.length === 0 ? (
              <PaymentsEmptyState
                title="No members available"
                message="No members are available for this billing preview. No charges were created."
              />
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead className={ui.thead}>
                    <tr>
                      <th className={ui.th}>Member</th>
                      <th className={ui.th}>Result</th>
                      <th className={ui.th}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loaded.preview.lines.map((line) => (
                      <tr key={line.memberId} className={ui.tr}>
                        <td className={ui.td}>{line.memberName}</td>
                        <td className={ui.td}>{line.pricing.explanation}</td>
                        <td className={`${ui.td} whitespace-nowrap font-medium text-heading`}>
                          {line.pricing.currency
                            ? formatMoney(line.grossAmountMinor, line.pricing.currency, loaded.locale)
                            : "Review"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ModuleCard>

          <ModuleCard
            title="Generate charges"
            description="Review the preview first. Confirmation is required before charges are created."
          >
            <PaymentsForm
              action={generateMembershipChargesAction}
              submitLabel="Confirm and generate"
              pendingLabel="Generating..."
            >
              <input type="hidden" name="frequency" value={frequency} className="hidden" />
              <input type="hidden" name="anchor_date" value={anchorDate} className="hidden" />
              <input type="hidden" name="fingerprint" value={loaded.preview.fingerprint} className="hidden" />
              <p className="text-sm leading-6 text-content-muted">
                Generation is idempotent for the same club, member, and billing period.
              </p>
            </PaymentsForm>
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
