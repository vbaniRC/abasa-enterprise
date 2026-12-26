import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { BillingScopeForm } from "@/app/dashboard/payments/_components/BillingScopeForm";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  FinancialIndicator,
  PaymentsEmptyState,
} from "@/app/dashboard/payments/_components/payments-ui";
import { generateMembershipChargesAction } from "@/app/dashboard/payments/_lib/actions";
import {
  billingConfirmationText,
  parseBillingScope,
  previewCanGenerate,
} from "@/app/dashboard/payments/_lib/billing";
import {
  isPaymentsFailure,
  loadBillingPreview,
  loadBillingSelectors,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";
import type { BillingFrequency } from "@/app/dashboard/payments/_lib/pricing";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams?: {
    scope?: string;
    member_id?: string;
    group_id?: string;
    frequency?: string;
    date?: string;
  };
};

export default async function BillingPage({ searchParams }: PageProps) {
  const frequency = (searchParams?.frequency ?? "monthly") as BillingFrequency;
  const anchorDate = searchParams?.date ?? new Date().toISOString().slice(0, 10);
  const scope = parseBillingScope({
    scope: searchParams?.scope,
    memberId: searchParams?.member_id,
    groupId: searchParams?.group_id,
  });
  const selectors = await loadBillingSelectors();
  const loaded = scope ? await loadBillingPreview(frequency, anchorDate, scope) : null;

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Billing preview"
      description="Choose a billing scope, review the preview, and confirm before any charges are created."
      backHref="/dashboard/payments"
    >
      <ModuleCard title="Billing scope">
        {isPaymentsFailure(selectors) ? (
          <ModuleAlert tone="warning">{selectors.message}</ModuleAlert>
        ) : (
          <BillingScopeForm
            members={selectors.members}
            groups={selectors.groups}
            scope={searchParams?.scope ?? ""}
            memberId={scope?.memberId ?? null}
            groupId={searchParams?.group_id ?? ""}
            frequency={frequency}
            anchorDate={anchorDate}
          />
        )}
      </ModuleCard>

      {!scope ? (
        <ModuleAlert tone="warning">
          Select individual member, selected group, or entire club before previewing charges. Opening this page does not create charges.
        </ModuleAlert>
      ) : null}

      {loaded && isPaymentsFailure(loaded) ? (
        <ModuleAlert tone="warning">{loaded.message}</ModuleAlert>
      ) : null}

      {loaded && !isPaymentsFailure(loaded) ? (
        <>
          <ModuleCard title={`${loaded.clubName} · ${loaded.preview.scope.label} · ${loaded.preview.periodKey}`}>
            <p className="mb-4 text-sm leading-6 text-content-muted">
              Billing scope: {loaded.preview.scope.label}. Period: {loaded.preview.periodKey}.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <FinancialIndicator label="Members considered" value={String(loaded.preview.membersConsidered)} />
              <FinancialIndicator label="Billable" value={String(loaded.preview.billableMembers)} />
              <FinancialIndicator label="Exempt" value={String(loaded.preview.exemptMembers)} />
              <FinancialIndicator label="No charge" value={String(loaded.preview.noChargeMembers)} />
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

          {loaded.preview.scope.kind === "individual" && loaded.preview.lines[0] ? (
            <ModuleCard title="Selected member">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FinancialIndicator label="Member" value={loaded.preview.lines[0].memberName} />
                <FinancialIndicator
                  label="Applicable fee"
                  value={
                    loaded.preview.lines[0].pricing.currency
                      ? formatMoney(
                          (loaded.preview.lines[0].pricing.amountMinor ?? 0) +
                            loaded.preview.lines[0].pricing.discountMinor,
                          loaded.preview.lines[0].pricing.currency,
                          loaded.locale
                        )
                      : "—"
                  }
                />
                <FinancialIndicator
                  label="Adjustments"
                  value={
                    loaded.preview.lines[0].pricing.currency
                      ? formatMoney(
                          loaded.preview.lines[0].pricing.discountMinor,
                          loaded.preview.lines[0].pricing.currency,
                          loaded.locale
                        )
                      : "—"
                  }
                />
                <FinancialIndicator
                  label="Final charge"
                  value={
                    loaded.preview.lines[0].noCharge
                      ? "No charge"
                      : loaded.preview.lines[0].pricing.currency
                        ? formatMoney(
                            loaded.preview.lines[0].grossAmountMinor,
                            loaded.preview.lines[0].pricing.currency,
                            loaded.locale
                          )
                        : "Review"
                  }
                />
              </div>
              <p className="mt-4 text-sm leading-6 text-content">
                {loaded.preview.lines[0].pricing.explanation}
              </p>
            </ModuleCard>
          ) : null}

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
                          {line.noCharge
                            ? "No charge"
                            : line.pricing.currency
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

          {loaded.preview.reviewMembers > 0 ? (
            <ModuleCard title="Members requiring review">
              <ul className="space-y-2">
                {loaded.preview.lines
                  .filter((line) => line.pricing.status === "review" || (!line.billable && !line.exempt && !line.noCharge))
                  .map((line) => (
                    <li key={line.memberId} className="text-sm leading-6 text-content">
                      {line.memberName}: {line.pricing.explanation}
                    </li>
                  ))}
              </ul>
            </ModuleCard>
          ) : null}

          <ModuleCard
            title="Generate charges"
            description="Review the preview first. Confirmation is required before charges are created."
          >
            {previewCanGenerate(loaded.preview) ? (
              <PaymentsForm
                action={generateMembershipChargesAction}
                submitLabel="Review confirmation"
                pendingLabel="Generating..."
                confirmMessage={billingConfirmationText(loaded.preview, loaded.locale)}
              >
                <input type="hidden" name="scope" value={loaded.preview.scope.kind} className="hidden" />
                <input type="hidden" name="member_id" value={loaded.preview.scope.memberId ?? ""} className="hidden" />
                <input type="hidden" name="group_id" value={loaded.preview.scope.groupId ?? ""} className="hidden" />
                <input type="hidden" name="frequency" value={frequency} className="hidden" />
                <input type="hidden" name="anchor_date" value={anchorDate} className="hidden" />
                <input type="hidden" name="fingerprint" value={loaded.preview.fingerprint} className="hidden" />
                <p className="text-sm leading-6 text-content-muted">
                  Generation stays inside the selected billing scope and does not charge members outside it.
                </p>
              </PaymentsForm>
            ) : (
              <ModuleAlert tone="warning">
                Charges cannot be generated for this preview. Resolve the review items in the selected scope, or choose a scope with at least one billable member.
              </ModuleAlert>
            )}
          </ModuleCard>
        </>
      ) : null}
    </ModuleShell>
  );
}
