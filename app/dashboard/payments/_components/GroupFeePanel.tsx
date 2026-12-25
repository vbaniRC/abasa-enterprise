import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import { saveGroupMembershipFeeAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadClubFinanceContext,
  loadGroupFees,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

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
  const current = fees.find((fee) => fee.active) ?? fees[0] ?? null;

  return (
    <ModuleCard
      title="Membership fee"
      description="Group membership fees are used by the central billing engine."
    >
      <p className="text-sm text-heading">
        {current
          ? `${formatMoney(current.amountMinor, current.currency)} · ${current.frequency}`
          : "No membership fee configured."}
      </p>
      <div className="mt-4">
        <PaymentsForm action={saveGroupMembershipFeeAction} submitLabel="Save group fee">
          <input type="hidden" name="group_id" value={groupId} />
          <label className={ui.label}>
            Amount
            <input name="amount" className={ui.input} required />
          </label>
          <label className={ui.label}>
            Currency
            <input name="currency" className={ui.input} defaultValue={context.currency} required />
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
          <label className={ui.label}>
            Effective date
            <input type="date" name="effective_from" className={ui.input} required />
          </label>
          <label className={ui.label}>
            End date
            <input type="date" name="effective_to" className={ui.input} />
          </label>
        </PaymentsForm>
      </div>
    </ModuleCard>
  );
}
