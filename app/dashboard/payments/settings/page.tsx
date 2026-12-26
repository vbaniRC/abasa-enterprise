import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import { PaymentsForm } from "@/app/dashboard/payments/_components/PaymentsForm";
import { VatCalculator } from "@/app/dashboard/payments/_components/VatCalculator";
import {
  FeeFact,
  PaymentsFieldSpan,
  VatNotice,
} from "@/app/dashboard/payments/_components/payments-ui";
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
import { vatCalculatorMessages } from "@/app/dashboard/payments/_lib/vat-calculator-i18n";

export const dynamic = "force-dynamic";

export default async function PaymentsSettingsPage() {
  const context = await loadClubFinanceContext();
  const vatUnconfirmed = !isPaymentsFailure(context) && !context.vat?.confirmed;
  const calculatorMessages = isPaymentsFailure(context)
    ? null
    : vatCalculatorMessages(context.locale);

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
          <VatNotice
            message={
              vatUnconfirmed
                ? "VAT configuration requires confirmation."
                : context.suggestion.message
            }
            disclaimer={VAT_LEGAL_DISCLAIMER}
            tone={vatUnconfirmed ? "warning" : "info"}
          />
          <ModuleCard title="Country suggestion">
            <div className="grid gap-4 sm:grid-cols-2">
              <FeeFact label="Suggestion" value={context.suggestion.message} />
              <FeeFact
                label="Suggested treatment"
                value={context.suggestion.suggestedTreatment ?? "Requires confirmation"}
              />
              <FeeFact
                label="Suggested rate"
                value={
                  context.suggestion.suggestedRateBps === null
                    ? "No verified country rate is available."
                    : `${bpsToPercentString(context.suggestion.suggestedRateBps)}%`
                }
              />
            </div>
          </ModuleCard>

          <ModuleCard title="Club classification and currency">
            <PaymentsForm
              action={saveClubFinancialSettingsAction}
              submitLabel="Save club settings"
              layout="grid"
              showReset
            >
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
              <PaymentsFieldSpan>
                <label className="flex items-start gap-2 text-sm text-content-muted">
                  <input type="checkbox" name="confirmed" value="yes" className="mt-1" />
                  I confirm these club financial settings.
                </label>
              </PaymentsFieldSpan>
            </PaymentsForm>
          </ModuleCard>

          <ModuleCard title="Confirmed VAT configuration">
            <PaymentsForm
              action={saveClubVatConfigurationAction}
              submitLabel="Save VAT configuration"
              layout="grid"
              showReset
            >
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
              <div>
                <label className={ui.label} htmlFor="vat-effective-from">
                  Effective date
                </label>
                <PaymentsDateField
                  id="vat-effective-from"
                  name="effective_from"
                  defaultValue={context.vat?.effectiveFrom ?? new Date().toISOString().slice(0, 10)}
                />
              </div>
              <label className={ui.label}>
                Change reason
                <input name="change_reason" className={ui.input} />
              </label>
              <PaymentsFieldSpan>
                <div className="space-y-3">
                  <label className="flex items-start gap-2 text-sm text-content-muted">
                    <input type="checkbox" name="price_includes_vat" value="yes" defaultChecked={context.vat?.priceIncludesVat} className="mt-1" />
                    Price includes VAT
                  </label>
                  <label className="flex items-start gap-2 text-sm text-content-muted">
                    <input type="checkbox" name="rate_differs" value="yes" className="mt-1" />
                    Entered rate differs from the country suggestion
                  </label>
                  <label className="flex items-start gap-2 text-sm text-content-muted">
                    <input type="checkbox" name="confirm_rate_override" value="yes" className="mt-1" />
                    I confirm the club-selected VAT rate
                  </label>
                  <label className="flex items-start gap-2 text-sm text-content-muted">
                    <input type="checkbox" name="confirmed" value="yes" className="mt-1" />
                    I confirm this VAT configuration. This is not automatic legal advice.
                  </label>
                </div>
              </PaymentsFieldSpan>
            </PaymentsForm>
          </ModuleCard>

          {calculatorMessages ? (
            <ModuleCard
              title={calculatorMessages.title}
              description={calculatorMessages.subtitle}
            >
              <VatCalculator
                key={context.currency}
                currency={context.currency}
                locale={context.locale}
              />
            </ModuleCard>
          ) : null}
        </>
      )}
    </ModuleShell>
  );
}
