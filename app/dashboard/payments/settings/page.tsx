import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import {
  saveClubFinancialSettingsAction,
  saveClubVatConfigurationAction,
} from "@/app/dashboard/payments/_lib/actions";
import {
  isPaymentsFailure,
  loadClubFinanceContext,
} from "@/app/dashboard/payments/_lib/data";
import { bpsToPercentString } from "@/app/dashboard/payments/_lib/money";
import { VAT_LEGAL_DISCLAIMER, VAT_TREATMENTS } from "@/app/dashboard/payments/_lib/vat";

export const dynamic = "force-dynamic";

export default async function PaymentsSettingsPage() {
  const context = await loadClubFinanceContext();

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Club financial settings"
      description="Classification, currency, and confirmed VAT treatment."
      backHref="/dashboard/payments"
    >
      {isPaymentsFailure(context) ? (
        <ModuleAlert tone="warning">{context.message}</ModuleAlert>
      ) : (
        <>
          <ModuleAlert>{VAT_LEGAL_DISCLAIMER}</ModuleAlert>
          <ModuleCard title="Country suggestion">
            <p className="text-sm text-content-muted">{context.suggestion.message}</p>
            <p className="mt-2 text-sm text-content-muted">
              Suggested treatment: {context.suggestion.suggestedTreatment ?? "Requires confirmation"}
            </p>
            <p className="text-sm text-content-muted">
              Suggested rate:{" "}
              {context.suggestion.suggestedRateBps === null
                ? "VAT configuration requires confirmation."
                : `${bpsToPercentString(context.suggestion.suggestedRateBps)}%`}
            </p>
          </ModuleCard>

          <ModuleCard title="Club classification and currency">
            <PaymentsForm action={saveClubFinancialSettingsAction} submitLabel="Save club settings">
              <label className={ui.label}>
                Classification
                <select name="classification" className={ui.input} defaultValue={context.classification}>
                  <option value="amateur">Amateur</option>
                  <option value="professional">Professional</option>
                </select>
              </label>
              <label className={ui.label}>
                Default currency
                <input name="currency" className={ui.input} defaultValue={context.currency} />
              </label>
              <label className={ui.label}>
                Timezone
                <input name="timezone" className={ui.input} defaultValue={context.timezone} />
              </label>
              <label className={ui.label}>
                Locale
                <input name="locale" className={ui.input} defaultValue={context.locale} />
              </label>
              <label className="flex items-center gap-2 text-sm text-content-muted">
                <input type="checkbox" name="confirmed" value="yes" />
                I confirm these club financial settings.
              </label>
            </PaymentsForm>
          </ModuleCard>

          <ModuleCard title="Confirmed VAT configuration">
            <PaymentsForm action={saveClubVatConfigurationAction} submitLabel="Save VAT configuration">
              <label className={ui.label}>
                Treatment
                <select
                  name="treatment"
                  className={ui.input}
                  defaultValue={context.vat?.treatment ?? context.suggestion.suggestedTreatment ?? "VAT_NOT_APPLICABLE"}
                >
                  {VAT_TREATMENTS.map((treatment) => (
                    <option key={treatment} value={treatment}>
                      {treatment}
                    </option>
                  ))}
                </select>
              </label>
              <label className={ui.label}>
                VAT category
                <input name="category" className={ui.input} defaultValue={context.vat?.category ?? ""} />
              </label>
              <label className={ui.label}>
                VAT rate (%)
                <input
                  name="rate"
                  className={ui.input}
                  defaultValue={
                    context.vat ? bpsToPercentString(context.vat.rateBps) : ""
                  }
                />
              </label>
              <label className={ui.label}>
                Exemption reason
                <input
                  name="exemption_reason"
                  className={ui.input}
                  defaultValue={context.vat?.exemptionReason ?? ""}
                />
              </label>
              <label className={ui.label}>
                Effective date
                <input
                  type="date"
                  name="effective_from"
                  className={ui.input}
                  defaultValue={context.vat?.effectiveFrom ?? new Date().toISOString().slice(0, 10)}
                />
              </label>
              <label className={ui.label}>
                Change reason
                <input name="change_reason" className={ui.input} />
              </label>
              <label className="flex items-center gap-2 text-sm text-content-muted">
                <input type="checkbox" name="price_includes_vat" value="yes" defaultChecked={context.vat?.priceIncludesVat} />
                Price includes VAT
              </label>
              <label className="flex items-center gap-2 text-sm text-content-muted">
                <input type="checkbox" name="rate_differs" value="yes" />
                Entered rate differs from the country suggestion
              </label>
              <label className="flex items-center gap-2 text-sm text-content-muted">
                <input type="checkbox" name="confirm_rate_override" value="yes" />
                I confirm the club-selected VAT rate
              </label>
              <label className="flex items-center gap-2 text-sm text-content-muted">
                <input type="checkbox" name="confirmed" value="yes" />
                I confirm this VAT configuration. This is not automatic legal advice.
              </label>
            </PaymentsForm>
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
