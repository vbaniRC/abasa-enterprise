import {
  formatFeeAmount,
  formatFeeDate,
  pricingSourceLabel,
  type MemberFeeDisplay,
} from "@/app/dashboard/payments/_lib/fee-display";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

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
  const upcomingText = upcomingAmount ?? display.upcomingMessage ?? "None";

  return (
    <div className="grid gap-3 text-sm text-content-muted sm:grid-cols-2">
      <p>
        Current membership fee:{" "}
        <span className="text-heading">
          {currentAmount ?? display.currentMessage}
        </span>
      </p>
      <p>
        Upcoming membership fee:{" "}
        <span className="text-heading">{upcomingText}</span>
      </p>
      <p>
        Pricing source:{" "}
        {currentAmount
          ? pricingSourceLabel(display.current)
          : display.upcoming
            ? pricingSourceLabel(display.upcoming)
            : "None"}
      </p>
      {display.upcoming && currentAmount ? (
        <p>Upcoming source: {pricingSourceLabel(display.upcoming)}</p>
      ) : null}
      <p>
        Effective date:{" "}
        {display.upcomingEffectiveFrom
          ? formatFeeDate(display.upcomingEffectiveFrom)
          : "None"}
      </p>
      <p>Override: {overrideKind ?? "None"}</p>
      <p>Billing status: {billingStatus}</p>
      <p>Outstanding balance: {formatMoney(outstandingMinor, outstandingCurrency, locale)}</p>
      <p>VAT status: {display.vatLabel}</p>
    </div>
  );
}
