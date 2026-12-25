import { formatMoney } from "@/app/dashboard/payments/_lib/money";
import {
  resolveMembershipPrice,
  type FamilyDiscount,
  type GroupFeeConfig,
  type MemberOverride,
  type PricingResult,
} from "@/app/dashboard/payments/_lib/pricing";
import type { ClubVatConfiguration } from "@/app/dashboard/payments/_lib/vat";

export type MemberFeeDisplay = {
  currentDate: string;
  current: PricingResult;
  currentMessage: string;
  upcoming: PricingResult | null;
  upcomingMessage: string | null;
  upcomingEffectiveFrom: string | null;
  vatLabel: string;
};

const FREQUENCY_LABEL: Record<string, string> = {
  monthly: "month",
  quarterly: "quarter",
  annually: "year",
  one_time: "one-time",
};

export function clubLocalDate(now: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Invalid club timezones fall back to the UTC calendar date.
  }
  return now.toISOString().slice(0, 10);
}

export function formatFeeDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  if (!year || !month || !day) return isoDate;
  return `${day}.${month}.${year}`;
}

export function formatFeeAmount(pricing: PricingResult, locale = "en"): string | null {
  if (pricing.status === "exempt") return "Exempt";
  if (pricing.amountMinor === null || !pricing.currency) return null;
  const amount = formatMoney(pricing.amountMinor, pricing.currency, locale);
  const frequency = pricing.frequency ? FREQUENCY_LABEL[pricing.frequency] : null;
  return frequency ? `${amount} / ${frequency}` : amount;
}

export function pricingSourceLabel(pricing: PricingResult): string {
  if (pricing.source === "highest_group_fee") {
    return pricing.groupName || "Group fee";
  }
  if (pricing.source === "family_discount") return "Family discount";
  if (pricing.source === "none") return "None";
  return "Individual override";
}

export function vatStatusLabel(vat: ClubVatConfiguration | null): string {
  if (!vat?.confirmed) return "VAT configuration requires confirmation";
  if (vat.treatment === "VAT_NOT_APPLICABLE") return "VAT not applicable";
  if (vat.treatment === "VAT_EXEMPT") return "VAT exempt";
  if (vat.treatment === "ZERO_RATED") return "Zero-rated";
  if (vat.treatment === "VAT_APPLICABLE") return "VAT applicable";
  return "VAT confirmed";
}

function nextDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function isEffectiveOn(
  effectiveFrom: string,
  effectiveTo: string | null,
  onDate: string
): boolean {
  if (effectiveFrom > onDate) return false;
  if (effectiveTo && effectiveTo < onDate) return false;
  return true;
}

function discountsOnDate(
  discounts: readonly FamilyDiscount[],
  onDate: string
): FamilyDiscount[] {
  return discounts.filter(
    (discount) =>
      discount.active &&
      isEffectiveOn(discount.effectiveFrom, discount.effectiveTo, onDate)
  );
}

function overrideApplies(override: MemberOverride | null, onDate: string): boolean {
  return Boolean(
    override?.active &&
      isEffectiveOn(override.effectiveFrom, override.effectiveTo, onDate)
  );
}

function priceOnDate(input: {
  onDate: string;
  memberGroupIds: readonly string[];
  groupFees: readonly GroupFeeConfig[];
  override: MemberOverride | null;
  familyDiscounts: readonly FamilyDiscount[];
}): PricingResult {
  const familyDiscounts = discountsOnDate(input.familyDiscounts, input.onDate);
  if (familyDiscounts.length > 1 && !overrideApplies(input.override, input.onDate)) {
    return {
      status: "review",
      source: "none",
      amountMinor: null,
      currency: null,
      frequency: null,
      groupId: null,
      groupName: null,
      discountMinor: 0,
      reviewReasons: ["override_conflict"],
      explanation: "More than one family discount applies and requires review.",
    };
  }
  return resolveMembershipPrice({
    onDate: input.onDate,
    memberGroupIds: input.memberGroupIds,
    groupFees: input.groupFees,
    override: input.override,
    familyDiscount: familyDiscounts[0] ?? null,
  });
}

function boundaryDates(input: {
  memberGroupIds: readonly string[];
  groupFees: readonly GroupFeeConfig[];
  override: MemberOverride | null;
  familyDiscounts: readonly FamilyDiscount[];
}): string[] {
  const dates = new Set<string>();
  const groups = new Set(input.memberGroupIds);
  for (const fee of input.groupFees) {
    if (!fee.active || !groups.has(fee.groupId)) continue;
    dates.add(fee.effectiveFrom);
    if (fee.effectiveTo) dates.add(nextDay(fee.effectiveTo));
  }
  if (input.override?.active) {
    dates.add(input.override.effectiveFrom);
    if (input.override.effectiveTo) dates.add(nextDay(input.override.effectiveTo));
  }
  for (const discount of input.familyDiscounts) {
    if (!discount.active) continue;
    dates.add(discount.effectiveFrom);
    if (discount.effectiveTo) dates.add(nextDay(discount.effectiveTo));
  }
  return Array.from(dates).sort();
}

function sameDisplayedFee(left: PricingResult, right: PricingResult): boolean {
  const sameFee =
    left.status === right.status &&
    left.amountMinor === right.amountMinor &&
    left.currency === right.currency &&
    left.frequency === right.frequency &&
    left.source === right.source &&
    left.groupId === right.groupId &&
    left.reviewReasons.join(",") === right.reviewReasons.join(",");
  if (!sameFee) return false;
  if (left.status === "review" || right.status === "review") {
    return left.explanation === right.explanation;
  }
  return true;
}

function isDisplayableFee(pricing: PricingResult): boolean {
  return pricing.status === "priced" || pricing.status === "exempt";
}

function isPricingConflict(pricing: PricingResult): boolean {
  return (
    pricing.status === "review" &&
    !pricing.reviewReasons.includes("missing_price")
  );
}

function currentMessage(current: PricingResult, hasUpcomingChange: boolean): string {
  if (isDisplayableFee(current)) {
    return formatFeeAmount(current) ?? current.explanation;
  }
  if (current.reviewReasons.includes("missing_price") && hasUpcomingChange) {
    return "No membership fee effective for the current period.";
  }
  if (current.reviewReasons.includes("missing_price")) {
    return "No membership fee is configured.";
  }
  return current.explanation;
}

function upcomingMessage(upcoming: PricingResult | null): string | null {
  if (!upcoming) return null;
  if (isDisplayableFee(upcoming)) return formatFeeAmount(upcoming);
  return upcoming.explanation;
}

export function resolveMemberFeeDisplay(input: {
  now: Date;
  timeZone: string;
  memberGroupIds: readonly string[];
  groupFees: readonly GroupFeeConfig[];
  override: MemberOverride | null;
  familyDiscounts: readonly FamilyDiscount[];
  vat: ClubVatConfiguration | null;
}): MemberFeeDisplay {
  const currentDate = clubLocalDate(input.now, input.timeZone);
  const current = priceOnDate({ ...input, onDate: currentDate });
  let upcoming: PricingResult | null = null;
  let upcomingEffectiveFrom: string | null = null;

  for (const onDate of boundaryDates(input)) {
    if (onDate <= currentDate) continue;
    const candidate = priceOnDate({ ...input, onDate });
    if (sameDisplayedFee(current, candidate)) continue;
    if (isDisplayableFee(candidate) || isPricingConflict(candidate)) {
      upcoming = candidate;
      upcomingEffectiveFrom = onDate;
      break;
    }
  }

  return {
    currentDate,
    current,
    currentMessage: currentMessage(current, Boolean(upcoming)),
    upcoming,
    upcomingMessage: upcomingMessage(upcoming),
    upcomingEffectiveFrom,
    vatLabel: vatStatusLabel(input.vat),
  };
}
