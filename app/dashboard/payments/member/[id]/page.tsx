import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { MemberFeeSummary } from "@/app/dashboard/payments/_components/MemberFeeSummary";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  CurrentOverrideSummary,
  PaymentsEmptyState,
  PaymentsFieldSpan,
} from "@/app/dashboard/payments/_components/payments-ui";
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

          <ModuleCard
            title="Individual override"
            description="Custom fee, discount, and exemption stay separate from the saved group fee. Saving an override does not create a charge."
          >
            <div className="space-y-6">
              <CurrentOverrideSummary override={loaded.override} locale={loaded.locale} />
              <div>
                <h3 className="text-sm font-semibold text-heading">Edit override</h3>
                <p className="mt-1 text-sm leading-6 text-content-muted">
                  Choose the override type, then enter the amount, discount, or dates that apply.
                </p>
                <div className="mt-4">
                  <PaymentsForm
                    action={saveMemberFeeOverrideAction}
                    submitLabel="Save override"
                    layout="grid"
                    showReset
                  >
                    <input type="hidden" name="member_id" value={loaded.member.id} className="hidden" />
                    <label className={ui.label}>
                      Override type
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
                    <div>
                      <label className={ui.label} htmlFor="override-effective-from">
                        Effective date
                      </label>
                      <PaymentsDateField
                        id="override-effective-from"
                        name="effective_from"
                        required
                      />
                    </div>
                    <div>
                      <label className={ui.label} htmlFor="override-effective-to">
                        End date
                      </label>
                      <PaymentsDateField id="override-effective-to" name="effective_to" />
                    </div>
                    <PaymentsFieldSpan>
                      <label className={ui.label}>
                        Reason
                        <input name="reason" className={ui.input} required />
                      </label>
                    </PaymentsFieldSpan>
                  </PaymentsForm>
                </div>
              </div>
            </div>
          </ModuleCard>

          <ModuleCard title="Charges and payments">
            {loaded.charges.length === 0 && loaded.payments.length === 0 ? (
              <PaymentsEmptyState
                title="No membership charges yet"
                message="No payments recorded. A configured membership fee is not a charge until billing generates one."
                actionHref="/dashboard/payments/billing"
                actionLabel="Open billing preview"
              />
            ) : (
              <div className="space-y-4">
                {loaded.charges.length === 0 ? (
                  <PaymentsEmptyState
                    title="No membership charges yet"
                    message="No membership charges are recorded for this member."
                  />
                ) : (
                  <div className="space-y-3">
                    {loaded.charges.map((charge) => (
                      <div
                        key={charge.id}
                        className="rounded-2xl border border-panel bg-panel-inset p-4"
                      >
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
                          Charge {charge.status}
                        </p>
                        <p className="mt-2 break-words text-lg font-semibold text-heading">
                          {formatMoney(Number(charge.gross_amount_minor), charge.currency, loaded.locale)}
                        </p>
                        <p className="mt-1 text-sm text-content-muted">
                          Outstanding{" "}
                          {formatMoney(
                            Number(charge.gross_amount_minor) - Number(charge.allocated_minor),
                            charge.currency,
                            loaded.locale
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {loaded.payments.length === 0 ? (
                  <PaymentsEmptyState
                    title="No payments recorded"
                    message="No membership payments are recorded for this member."
                    actionHref="/dashboard/payments/record"
                    actionLabel="Record payment"
                  />
                ) : (
                  loaded.payments.map((payment) => (
                    <div key={payment.id} className="rounded-2xl border border-panel p-4">
                      <p className="break-words text-lg font-semibold text-heading">
                        {formatMoney(Number(payment.amount_minor), payment.currency, loaded.locale)}
                      </p>
                      <p className="mt-1 text-sm text-content-muted">
                        {payment.method}
                        {payment.reversed ? " · reversed" : ""}
                      </p>
                      {!payment.reversed ? (
                        <div className="mt-4 border-t border-panel pt-4">
                          <p className="mb-3 text-sm leading-6 text-content-muted">
                            Reversing a payment keeps the original record and requires a correction reason.
                          </p>
                          <PaymentsForm
                            action={reverseMembershipPaymentAction}
                            submitLabel="Reverse payment"
                            pendingLabel="Reversing..."
                            submitTone="danger"
                          >
                            <input type="hidden" name="payment_id" value={payment.id} className="hidden" />
                            <label className={ui.label}>
                              Correction reason
                              <input
                                name="reason"
                                className={ui.input}
                                placeholder="Correction reason"
                                required
                              />
                            </label>
                          </PaymentsForm>
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            )}
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
