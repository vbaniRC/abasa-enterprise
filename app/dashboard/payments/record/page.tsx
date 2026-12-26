import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import { RecordPaymentFields } from "@/app/dashboard/payments/_components/RecordPaymentFields";
import { PaymentsEmptyState } from "@/app/dashboard/payments/_components/payments-ui";
import { recordMembershipPaymentAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadClubFinanceContext,
} from "@/app/dashboard/payments/_lib/data";
import { getPaymentsAdminClient } from "@/app/dashboard/payments/_lib/db";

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
            <RecordPaymentFields
              members={members.map((member) => ({
                id: member.id,
                firstName: member.first_name,
                lastName: member.last_name,
              }))}
              charges={charges.map((charge) => ({
                id: charge.id,
                memberId: charge.member_id,
                memberName: charge.member_name,
                status: charge.status,
                outstandingMinor: Number(charge.gross_amount_minor) - Number(charge.allocated_minor),
                currency: charge.currency,
              }))}
              currency={context.currency}
              locale={context.locale}
            />
          </PaymentsForm>
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
