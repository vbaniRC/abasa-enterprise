import {
  FeeFact,
  VatNotice,
  overrideKindLabel,
} from "@/app/dashboard/payments/_components/payments-ui";
import {
  formatFeeAmount,
  formatFeeDate,
  pricingSourceLabel,
  type MemberFeeDisplay,
} from "@/app/dashboard/payments/_lib/fee-display";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";
import type { PricingResult } from "@/app/dashboard/payments/_lib/pricing";

function discountOrExemptionLabel(pricing: PricingResult): string | null {
  if (pricing.status === "exempt") return "Exempt";
  if (
    pricing.source === "family_discount" ||
    pricing.source === "individual_discount"
  ) {
    return pricingSourceLabel(pricing);
  }
  return null;
}

export function MemberFeeSummary({
  display,
  overrideKind,
  billingStatus,
  outstandingMinor,
  outstandingCurrency,
  locale = "en",
}: {
  display: MemberFeeDisplay;
  overrideKind: string | null;
  billingStatus: string;
  outstandingMinor: number;
  outstandingCurrency: string;
  locale?: string;
}) {
  const currentAmount = formatFeeAmount(display.current, locale);
  const upcomingAmount = display.upcoming
    ? formatFeeAmount(display.upcoming, locale)
    : null;
  const currentSource = currentAmount
    ? pricingSourceLabel(display.current)
    : display.upcoming
      ? pricingSourceLabel(display.upcoming)
      : "None";
  const upcomingSource = display.upcoming
    ? pricingSourceLabel(display.upcoming)
    : null;
  const currentDiscount = discountOrExemptionLabel(display.current);
  const upcomingDiscount = display.upcoming
    ? discountOrExemptionLabel(display.upcoming)
    : null;
  const discountOrExemption = currentAmount
    ? currentDiscount ?? "None"
    : upcomingDiscount ?? "None";
  const discountLabel =
    !currentAmount && upcomingDiscount
      ? "Upcoming discount or exemption"
      : "Discount or exemption";
  const vatNeedsConfirmation = display.vatLabel
    .toLowerCase()
    .includes("requires confirmation");

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-panel bg-panel-inset p-4 sm:p-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            Current membership fee
          </h3>
          <p className="mt-3 break-words text-2xl font-semibold tracking-tight text-heading sm:text-3xl">
            {currentAmount ?? display.currentMessage}
          </p>
          <p className="mt-2 text-sm leading-6 text-content-muted">
            {currentAmount
              ? "Fee configured for the current club period. This is not a generated charge."
              : "No fee is currently payable from the configured membership pricing."}
          </p>
        </section>

        <section className="rounded-2xl border border-panel bg-panel-inset p-4 sm:p-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            Upcoming membership fee
          </h3>
          <p className="mt-3 break-words text-2xl font-semibold tracking-tight text-heading sm:text-3xl">
            {upcomingAmount ?? display.upcomingMessage ?? "None"}
          </p>
          <p className="mt-2 text-sm leading-6 text-content-muted">
            {display.upcoming
              ? display.upcoming.status === "review"
                ? "This upcoming pricing change requires review. It is not a scheduled payable fee."
                : "Scheduled for a later date. This upcoming fee is not currently payable."
              : "No later membership fee is scheduled."}
          </p>
          {upcomingSource ? (
            <p className="mt-3 text-sm text-heading">Source: {upcomingSource}</p>
          ) : null}
          {display.upcomingEffectiveFrom ? (
            <p className="mt-2 text-sm text-heading">
              Effective from: {formatFeeDate(display.upcomingEffectiveFrom)}
            </p>
          ) : null}
        </section>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <FeeFact
          label={currentAmount ? "Pricing source" : "Upcoming pricing source"}
          value={currentSource}
        />
        {display.upcoming && currentAmount ? (
          <FeeFact label="Upcoming source" value={upcomingSource ?? "None"} />
        ) : null}
        <FeeFact
          label="Effective date"
          value={
            display.upcomingEffectiveFrom
              ? formatFeeDate(display.upcomingEffectiveFrom)
              : "None"
          }
        />
        <FeeFact label="Individual override" value={overrideKindLabel(overrideKind)} />
        <FeeFact label={discountLabel} value={discountOrExemption} />
        <FeeFact label="Billing status" value={billingStatus} />
        <FeeFact
          label="Outstanding balance"
          value={formatMoney(outstandingMinor, outstandingCurrency, locale)}
        />
        <FeeFact label="VAT status" value={display.vatLabel} />
      </div>

      {vatNeedsConfirmation ? (
        <VatNotice
          title="VAT status"
          message={display.vatLabel}
          disclaimer="A configured membership fee is separate from VAT confirmation and from any generated charge."
        />
      ) : null}
    </div>
  );
}
