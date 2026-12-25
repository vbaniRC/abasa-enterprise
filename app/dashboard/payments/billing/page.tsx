import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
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
        <form className="grid gap-4 sm:grid-cols-3" method="get">
          <label className={ui.label}>
            Frequency
            <select name="frequency" className={ui.input} defaultValue={frequency}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annually">Annually</option>
              <option value="one_time">One-time</option>
            </select>
          </label>
          <label className={ui.label}>
            Anchor date
            <input type="date" name="date" className={ui.input} defaultValue={anchorDate} />
          </label>
          <div className="flex items-end">
            <button className={ui.btnSecondary} type="submit">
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
              <p>Members considered: {loaded.preview.membersConsidered}</p>
              <p>Billable: {loaded.preview.billableMembers}</p>
              <p>Exempt: {loaded.preview.exemptMembers}</p>
              <p>Review: {loaded.preview.reviewMembers}</p>
              <p>Missing price: {loaded.preview.missingPriceWarnings}</p>
              <p>
                Net:{" "}
                {loaded.preview.currency
                  ? formatMoney(loaded.preview.totalNetMinor, loaded.preview.currency)
                  : "—"}
              </p>
              <p>
                VAT:{" "}
                {loaded.preview.currency
                  ? formatMoney(loaded.preview.totalVatMinor, loaded.preview.currency)
                  : "—"}
              </p>
              <p>
                Gross:{" "}
                {loaded.preview.currency
                  ? formatMoney(loaded.preview.totalGrossMinor, loaded.preview.currency)
                  : "—"}
              </p>
            </div>
            {loaded.preview.validationErrors.map((error) => (
              <p key={error} className="mt-3 text-sm text-warning">
                {error}
              </p>
            ))}
          </ModuleCard>

          <ModuleCard title="Preview lines">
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
                      <td className={ui.td}>
                        {line.pricing.currency
                          ? formatMoney(line.grossAmountMinor, line.pricing.currency)
                          : "Review"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ModuleCard>

          <ModuleCard title="Generate charges">
            <PaymentsForm action={generateMembershipChargesAction} submitLabel="Confirm and generate">
              <input type="hidden" name="frequency" value={frequency} />
              <input type="hidden" name="anchor_date" value={anchorDate} />
              <input type="hidden" name="fingerprint" value={loaded.preview.fingerprint} />
              <p className="text-sm text-content-muted">
                Generation is idempotent for the same club, member, and billing period.
              </p>
            </PaymentsForm>
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
