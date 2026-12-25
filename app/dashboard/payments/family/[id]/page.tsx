import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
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
          <ModuleAlert>
            A parent-child relationship does not grant unrestricted financial access.
            This view is limited to club OWNER and ADMINISTRATOR.
          </ModuleAlert>
          <ModuleCard title={`${loaded.parent.first_name} ${loaded.parent.last_name}`}>
            <p className="text-sm text-content-muted">
              Children:{" "}
              {loaded.members
                .map((member) => `${member.first_name} ${member.last_name}`)
                .join(", ") || "None linked"}
            </p>
            {loaded.charges.map((charge) => (
              <p key={charge.id} className="mt-2 text-sm text-content-muted">
                {charge.member_name}:{" "}
                {formatMoney(Number(charge.gross_amount_minor), charge.currency)} · {charge.status}
              </p>
            ))}
          </ModuleCard>
          <ModuleCard title="Family discount">
            <PaymentsForm action={saveFamilyDiscountAction} submitLabel="Save family discount">
              <input type="hidden" name="parent_id" value={loaded.parent.id} />
              <label className={ui.label}>
                Kind
                <select name="kind" className={ui.input} defaultValue="percent_discount">
                  <option value="percent_discount">Percentage discount</option>
                  <option value="fixed_discount">Fixed-amount discount</option>
                </select>
              </label>
              <input name="percent" className={ui.input} placeholder="Percent" />
              <input name="amount" className={ui.input} placeholder="Amount" />
              <input name="currency" className={ui.input} defaultValue={loaded.currency} />
              <input type="date" name="effective_from" className={ui.input} required />
              <input type="date" name="effective_to" className={ui.input} />
              <input name="reason" className={ui.input} placeholder="Reason" required />
            </PaymentsForm>
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
