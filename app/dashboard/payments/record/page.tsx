import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  PaymentsEmptyState,
  PaymentsFieldSpan,
} from "@/app/dashboard/payments/_components/payments-ui";
import { recordMembershipPaymentAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadClubFinanceContext,
} from "@/app/dashboard/payments/_lib/data";
import { getPaymentsAdminClient } from "@/app/dashboard/payments/_lib/db";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

export const dynamic = "force-dynamic";

export default async function RecordPaymentPage() {
  const context = await loadClubFinanceContext();
  const membersResult = !isPaymentsFailure(context)
    ? await getPaymentsAdminClient()
        .from("members")
        .select("id, first_name, last_name")
        .eq("club_id", context.clubId)
        .order("last_name")
    : { data: [], error: null };
  const chargesResult = !isPaymentsFailure(context)
    ? await getPaymentsAdminClient()
        .from("membership_charges")
        .select("id, member_id, member_name, gross_amount_minor, allocated_minor, currency, status")
        .eq("club_id", context.clubId)
        .in("status", ["OPEN", "PARTIALLY_PAID", "OVERDUE"])
    : { data: [], error: null };
  const members = membersResult.data ?? [];
  const charges = chargesResult.data ?? [];
  const membersLoadFailed = Boolean(membersResult.error);
  const chargesLoadFailed = Boolean(chargesResult.error);

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Record payment"
      description="Manual bank transfer, cash, card, or other. Stripe is not activated."
      backHref="/dashboard/payments"
    >
      {isPaymentsFailure(context) ? (
        <ModuleAlert tone="warning">{context.message}</ModuleAlert>
      ) : membersLoadFailed ? (
        <ModuleAlert tone="warning">
          Club members could not be loaded. Payment recording is unavailable until the member list loads.
        </ModuleAlert>
      ) : members.length === 0 ? (
        <ModuleCard title="Record payment">
          <PaymentsEmptyState
            title="No members available"
            message="A payment can be recorded only after a club member exists. No payment was created."
          />
        </ModuleCard>
      ) : (
        <ModuleCard
          title="Payment details"
          description="Select the member, optional charge, amount, and method. Allocation follows the existing payment rules."
        >
          {chargesLoadFailed ? (
            <div className="mb-5">
              <ModuleAlert tone="warning">
                Open membership charges could not be loaded. A payment can still be recorded as unallocated.
              </ModuleAlert>
            </div>
          ) : charges.length === 0 ? (
            <p className="mb-5 text-sm leading-6 text-content-muted">
              No open membership charges are available. A payment can still be recorded as unallocated.
            </p>
          ) : null}
          <PaymentsForm
            action={recordMembershipPaymentAction}
            submitLabel="Record payment"
            pendingLabel="Recording..."
            layout="grid"
            showReset
          >
            <label className={ui.label}>
              Member
              <select name="member_id" className={ui.input} required>
                <option value="">Select member</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.first_name} {member.last_name}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.label}>
              Charge
              <select name="charge_id" className={ui.input}>
                <option value="">Unallocated payment</option>
                {charges.map((charge) => (
                  <option key={charge.id} value={charge.id}>
                    {charge.member_name} · {charge.status} ·{" "}
                    {formatMoney(
                      Number(charge.gross_amount_minor) - Number(charge.allocated_minor),
                      charge.currency,
                      context.locale
                    )}{" "}
                    outstanding
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.label}>
              Amount
              <input name="amount" className={ui.input} required />
            </label>
            <label className={ui.label}>
              Currency
              <input name="currency" className={ui.input} defaultValue={context.currency} required />
            </label>
            <div>
              <label className={ui.label} htmlFor="payment-paid-on">
                Payment date
              </label>
              <PaymentsDateField
                id="payment-paid-on"
                name="paid_on"
                defaultValue={new Date().toISOString().slice(0, 10)}
                required
              />
            </div>
            <label className={ui.label}>
              Method
              <select name="method" className={ui.input} defaultValue="bank_transfer">
                <option value="bank_transfer">Bank transfer</option>
                <option value="cash">Cash</option>
                <option value="card_manual">Card payment recorded manually</option>
                <option value="other">Other</option>
              </select>
            </label>
            <PaymentsFieldSpan>
              <label className={ui.label}>
                External reference
                <input name="external_reference" className={ui.input} />
              </label>
            </PaymentsFieldSpan>
            <PaymentsFieldSpan>
              <label className={ui.label}>
                Notes
                <textarea name="notes" className={ui.input} rows={3} />
              </label>
            </PaymentsFieldSpan>
          </PaymentsForm>
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
