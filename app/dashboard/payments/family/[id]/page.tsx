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
  VatNotice,
} from "@/app/dashboard/payments/_components/payments-ui";
import { saveFamilyDiscountAction } from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadFamilyFinance,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

export const dynamic = "force-dynamic";

export default async function FamilyPaymentsPage({
  params,
}: {
  params: { id: string };
}) {
  const parentId = Number(params.id);
  const loaded = Number.isFinite(parentId)
    ? await loadFamilyFinance(parentId)
    : { ok: false as const, message: "Invalid parent." };

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Family finances"
      description="Authorized club administration view. Parent self-service is a later phase."
      backHref="/dashboard/parents"
    >
      {isPaymentsFailure(loaded) ? (
        <ModuleAlert tone="warning">{loaded.message}</ModuleAlert>
      ) : (
        <>
          <VatNotice
            title="Access notice"
            message="A parent-child relationship does not grant unrestricted financial access. This view is limited to club OWNER and ADMINISTRATOR."
            tone="info"
          />
          <ModuleCard title={`${loaded.parent.first_name} ${loaded.parent.last_name}`}>
            <p className="text-sm leading-6 text-content-muted">
              Children:{" "}
              {loaded.members
                .map((member) => `${member.first_name} ${member.last_name}`)
                .join(", ") || "None linked"}
            </p>
            {loaded.charges.length === 0 ? (
              <div className="mt-4">
                <PaymentsEmptyState
                  title="No membership charges yet"
                  message="No family membership charges are recorded."
                />
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {loaded.charges.map((charge) => (
                  <div
                    key={charge.id}
                    className="rounded-2xl border border-panel bg-panel-inset p-4"
                  >
                    <p className="text-sm text-content-muted">{charge.member_name}</p>
                    <p className="mt-1 break-words text-lg font-semibold text-heading">
                      {formatMoney(Number(charge.gross_amount_minor), charge.currency, loaded.locale)}
                    </p>
                    <p className="mt-1 text-sm text-content-muted">{charge.status}</p>
                  </div>
                ))}
              </div>
            )}
          </ModuleCard>
          <ModuleCard title="Family discount">
            <PaymentsForm
              action={saveFamilyDiscountAction}
              submitLabel="Save family discount"
              layout="grid"
              showReset
            >
              <input type="hidden" name="parent_id" value={loaded.parent.id} className="hidden" />
              <label className={ui.label}>
                Kind
                <select name="kind" className={ui.input} defaultValue="percent_discount">
                  <option value="percent_discount">Percentage discount</option>
                  <option value="fixed_discount">Fixed-amount discount</option>
                </select>
              </label>
              <label className={ui.label}>
                Percent
                <input name="percent" className={ui.input} />
              </label>
              <label className={ui.label}>
                Amount
                <input name="amount" className={ui.input} />
              </label>
              <label className={ui.label}>
                Currency
                <input name="currency" className={ui.input} defaultValue={loaded.currency} />
              </label>
              <div>
                <label className={ui.label} htmlFor="family-effective-from">
                  Effective date
                </label>
                <PaymentsDateField
                  id="family-effective-from"
                  name="effective_from"
                  required
                />
              </div>
              <div>
                <label className={ui.label} htmlFor="family-effective-to">
                  End date
                </label>
                <PaymentsDateField id="family-effective-to" name="effective_to" />
              </div>
              <PaymentsFieldSpan>
                <label className={ui.label}>
                  Reason
                  <input name="reason" className={ui.input} required />
                </label>
              </PaymentsFieldSpan>
            </PaymentsForm>
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
