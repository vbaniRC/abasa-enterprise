import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import { recordMembershipPaymentAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadClubFinanceContext,
} from "@/app/dashboard/payments/_lib/data";
import { getPaymentsAdminClient } from "@/app/dashboard/payments/_lib/db";

export const dynamic = "force-dynamic";

export default async function RecordPaymentPage() {
  const context = await loadClubFinanceContext();
  const members =
    !isPaymentsFailure(context)
      ? (
          await getPaymentsAdminClient()
            .from("members")
            .select("id, first_name, last_name")
            .eq("club_id", context.clubId)
            .order("last_name")
        ).data ?? []
      : [];
  const charges =
    !isPaymentsFailure(context)
      ? (
          await getPaymentsAdminClient()
            .from("membership_charges")
            .select("id, member_id, member_name, gross_amount_minor, allocated_minor, currency, status")
            .eq("club_id", context.clubId)
            .in("status", ["OPEN", "PARTIALLY_PAID", "OVERDUE"])
        ).data ?? []
      : [];

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Record payment"
      description="Manual bank transfer, cash, card, or other. Stripe is not activated."
      backHref="/dashboard/payments"
    >
      {isPaymentsFailure(context) ? (
        <ModuleAlert tone="warning">{context.message}</ModuleAlert>
      ) : (
        <ModuleCard>
          <PaymentsForm action={recordMembershipPaymentAction} submitLabel="Record payment">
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
                    {charge.member_name} · {charge.status}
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
            <label className={ui.label}>
              Payment date
              <input
                type="date"
                name="paid_on"
                className={ui.input}
                defaultValue={new Date().toISOString().slice(0, 10)}
                required
              />
            </label>
            <label className={ui.label}>
              Method
              <select name="method" className={ui.input} defaultValue="bank_transfer">
                <option value="bank_transfer">Bank transfer</option>
                <option value="cash">Cash</option>
                <option value="card_manual">Card payment recorded manually</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className={ui.label}>
              External reference
              <input name="external_reference" className={ui.input} />
            </label>
            <label className={ui.label}>
              Notes
              <textarea name="notes" className={ui.input} />
            </label>
          </PaymentsForm>
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
