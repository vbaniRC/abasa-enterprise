import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { MemberFeeSummary } from "@/app/dashboard/payments/_components/MemberFeeSummary";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  reverseMembershipPaymentAction,
  saveMemberFeeOverrideAction,
} from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadMemberPayments,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

export const dynamic = "force-dynamic";

export default async function MemberPaymentsPage({
  params,
}: {
  params: { id: string };
}) {
  const memberId = Number(params.id);
  const loaded = Number.isFinite(memberId)
    ? await loadMemberPayments(memberId)
    : { ok: false as const, message: "Invalid member." };

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Member payments"
      description="Current fee, override, VAT treatment, and payment history."
      backHref="/dashboard/payments"
    >
      {isPaymentsFailure(loaded) ? (
        <ModuleAlert tone="warning">{loaded.message}</ModuleAlert>
      ) : (
        <>
          <ModuleCard title={`${loaded.member.first_name} ${loaded.member.last_name}`}>
            <MemberFeeSummary
              display={loaded.feeDisplay}
              overrideKind={loaded.override?.kind ?? null}
              billingStatus={
                loaded.charges.find(
                  (charge) => charge.status !== "PAID" && charge.status !== "CANCELLED"
                )?.status ?? (loaded.charges[0]?.status ?? "No charges generated")
              }
              outstandingMinor={loaded.charges.reduce(
                (sum, charge) =>
                  sum + (Number(charge.gross_amount_minor) - Number(charge.allocated_minor)),
                0
              )}
              outstandingCurrency={loaded.charges[0]?.currency ?? loaded.currency}
              locale={loaded.locale}
            />
          </ModuleCard>

          <ModuleCard title="Individual override">
            <PaymentsForm action={saveMemberFeeOverrideAction} submitLabel="Save override">
              <input type="hidden" name="member_id" value={loaded.member.id} />
              <label className={ui.label}>
                Kind
                <select name="kind" className={ui.input} defaultValue="custom_fee">
                  <option value="exemption">Full exemption</option>
                  <option value="custom_fee">Custom membership amount</option>
                  <option value="explicit_fee">Explicit fee selection</option>
                  <option value="percent_discount">Percentage discount</option>
                  <option value="fixed_discount">Fixed-amount discount</option>
                </select>
              </label>
              <label className={ui.label}>
                Amount
                <input name="amount" className={ui.input} />
              </label>
              <label className={ui.label}>
                Percent
                <input name="percent" className={ui.input} />
              </label>
              <label className={ui.label}>
                Currency
                <input name="currency" className={ui.input} defaultValue={loaded.currency} />
              </label>
              <label className={ui.label}>
                Frequency
                <select name="frequency" className={ui.input} defaultValue="monthly">
                  <option value="">Any billing period</option>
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
              <label className={ui.label}>
                Reason
                <input name="reason" className={ui.input} required />
              </label>
            </PaymentsForm>
          </ModuleCard>

          <ModuleCard title="Charges and payments">
            {loaded.charges.length === 0 && loaded.payments.length === 0 ? (
              <p className="text-sm text-content-muted">No membership financial history.</p>
            ) : (
              <div className="space-y-3">
                {loaded.charges.map((charge) => (
                  <p key={charge.id} className="text-sm text-content-muted">
                    Charge {charge.status}:{" "}
                    {formatMoney(Number(charge.gross_amount_minor), charge.currency)} · outstanding{" "}
                    {formatMoney(
                      Number(charge.gross_amount_minor) - Number(charge.allocated_minor),
                      charge.currency
                    )}
                  </p>
                ))}
                {loaded.payments.map((payment) => (
                  <div key={payment.id} className="rounded-2xl border border-panel p-3">
                    <p className="text-sm text-heading">
                      {formatMoney(Number(payment.amount_minor), payment.currency)} · {payment.method}
                      {payment.reversed ? " · reversed" : ""}
                    </p>
                    {!payment.reversed ? (
                      <PaymentsForm action={reverseMembershipPaymentAction} submitLabel="Reverse payment">
                        <input type="hidden" name="payment_id" value={payment.id} />
                        <input name="reason" className={ui.input} placeholder="Correction reason" required />
                      </PaymentsForm>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
