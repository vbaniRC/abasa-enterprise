import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  FeeFact,
  PaymentsEmptyState,
  PaymentsFieldSpan,
  formatConfiguredFee,
  frequencyName,
} from "@/app/dashboard/payments/_components/payments-ui";
import { saveGroupMembershipFeeAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadClubFinanceContext,
  loadGroupFees,
} from "@/app/dashboard/payments/_lib/data";
import { clubLocalDate, formatFeeDate } from "@/app/dashboard/payments/_lib/fee-display";

export async function GroupFeePanel({ groupId }: { groupId: string }) {
  const context = await loadClubFinanceContext();
  if (isPaymentsFailure(context)) {
    return (
      <ModuleCard title="Membership fee">
        <p className="text-sm text-content-muted">{context.message}</p>
      </ModuleCard>
    );
  }

  const fees = (await loadGroupFees(context.clubId)).filter(
    (fee) => fee.groupId === groupId
  );
  const today = clubLocalDate(new Date(), context.timezone);
  const activeFees = fees.filter((fee) => fee.active);
  const effectiveToday = activeFees.find(
    (fee) =>
      fee.effectiveFrom <= today && (!fee.effectiveTo || fee.effectiveTo >= today)
  );
  const upcomingFee = activeFees
    .filter((fee) => fee.effectiveFrom > today)
    .sort((left, right) => left.effectiveFrom.localeCompare(right.effectiveFrom))[0];
  const endedFee = activeFees
    .filter((fee) => fee.effectiveTo && fee.effectiveTo < today)
    .sort((left, right) => (right.effectiveTo ?? "").localeCompare(left.effectiveTo ?? ""))[0];
  const current = effectiveToday ?? upcomingFee ?? endedFee ?? fees[0] ?? null;
  const notYetEffective = Boolean(current && current.effectiveFrom > today);
  const windowEnded = Boolean(
    current && current.effectiveTo && current.effectiveTo < today
  );

  return (
    <ModuleCard
      title="Membership fee"
      description="Group membership fees are used by the central billing engine."
    >
      {current ? (
        <div className="rounded-2xl border border-panel bg-panel-inset p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            Configured membership fee
          </p>
          <p className="mt-3 break-words text-3xl font-semibold tracking-tight text-heading">
            {formatConfiguredFee(
              current.amountMinor,
              current.currency,
              current.frequency,
              context.locale
            )}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <FeeFact label="Billing frequency" value={frequencyName(current.frequency)} />
            <FeeFact
              label="Effective from"
              value={formatFeeDate(current.effectiveFrom)}
            />
            <FeeFact
              label="End date"
              value={current.effectiveTo ? formatFeeDate(current.effectiveTo) : "None"}
            />
          </div>
          {notYetEffective ? (
            <p className="mt-4 text-sm leading-6 text-content-muted">
              This configured fee starts on {formatFeeDate(current.effectiveFrom)} and is
              not currently payable.
            </p>
          ) : null}
          {windowEnded && current?.effectiveTo ? (
            <p className="mt-4 text-sm leading-6 text-content-muted">
              This configured fee ended on {formatFeeDate(current.effectiveTo)} and is
              not currently payable.
            </p>
          ) : null}
        </div>
      ) : (
        <PaymentsEmptyState
          title="No membership fee configured"
          message="Save a group membership fee to make the amount, billing frequency, and effective dates available for billing review."
        />
      )}

      <div className="mt-6">
        <h3 className="text-sm font-semibold text-heading">Save a membership fee</h3>
        <p className="mt-1 text-sm leading-6 text-content-muted">
          Enter the amount, frequency, and dates. Saving does not generate a charge.
        </p>
        <div className="mt-4">
          <PaymentsForm
            action={saveGroupMembershipFeeAction}
            submitLabel="Save group fee"
            layout="grid"
            showReset
          >
            <input type="hidden" name="group_id" value={groupId} className="hidden" />
            <label className={ui.label}>
              Amount
              <input name="amount" className={ui.input} required />
            </label>
            <label className={ui.label}>
              Currency
              <input
                name="currency"
                className={ui.input}
                defaultValue={context.currency}
                required
              />
            </label>
            <label className={ui.label}>
              Billing frequency
              <select name="frequency" className={ui.input} defaultValue="monthly">
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annually">Annually</option>
                <option value="one_time">One-time</option>
              </select>
            </label>
            <div>
              <label className={ui.label} htmlFor="group-fee-effective-from">
                Effective date
              </label>
              <PaymentsDateField
                id="group-fee-effective-from"
                name="effective_from"
                required
              />
            </div>
            <PaymentsFieldSpan>
              <div>
                <label className={ui.label} htmlFor="group-fee-effective-to">
                  End date
                </label>
                <PaymentsDateField id="group-fee-effective-to" name="effective_to" />
              </div>
            </PaymentsFieldSpan>
          </PaymentsForm>
        </div>
      </div>
    </ModuleCard>
  );
}
