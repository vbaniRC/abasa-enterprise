import {
  assertCurrencyCode,
  percentOfMinor,
  subtractMinor,
} from "@/app/dashboard/payments/_lib/money";

export const BILLING_FREQUENCIES = [
  "monthly",
  "quarterly",
  "annually",
  "one_time",
] as const;

export type BillingFrequency = (typeof BILLING_FREQUENCIES)[number];

export const OVERRIDE_KINDS = [
  "exemption",
  "custom_fee",
  "explicit_fee",
  "percent_discount",
  "fixed_discount",
] as const;

export type OverrideKind = (typeof OVERRIDE_KINDS)[number];

export type GroupFeeConfig = {
  groupId: string;
  groupName: string;
  amountMinor: number;
  currency: string;
  frequency: BillingFrequency;
  effectiveFrom: string;
  effectiveTo: string | null;
  active: boolean;
};

export type MemberOverride = {
  kind: OverrideKind;
  amountMinor: number | null;
  percentBps: number | null;
  currency: string | null;
  frequency: BillingFrequency | null;
  selectedGroupId: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  active: boolean;
};

export type FamilyDiscount = {
  kind: "percent_discount" | "fixed_discount";
  amountMinor: number | null;
  percentBps: number | null;
  currency: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  active: boolean;
};

export type PricingReviewReason =
  | "missing_price"
  | "incompatible_currency"
  | "incompatible_frequency"
  | "override_conflict"
  | "zero_requires_approval";

export type PricingResult = {
  status: "priced" | "exempt" | "review";
  source:
    | "exemption"
    | "custom_fee"
    | "explicit_fee"
    | "individual_discount"
    | "family_discount"
    | "highest_group_fee"
    | "none";
  amountMinor: number | null;
  currency: string | null;
  frequency: BillingFrequency | null;
  groupId: string | null;
  groupName: string | null;
  discountMinor: number;
  reviewReasons: PricingReviewReason[];
  explanation: string;
};

function isEffective(
  effectiveFrom: string,
  effectiveTo: string | null,
  onDate: string
): boolean {
  if (effectiveFrom > onDate) return false;
  if (effectiveTo && effectiveTo < onDate) return false;
  return true;
}

export function applicableGroupFees(
  fees: readonly GroupFeeConfig[],
  memberGroupIds: readonly string[],
  onDate: string
): GroupFeeConfig[] {
  const membership = new Set(memberGroupIds);
  return fees.filter(
    (fee) =>
      fee.active &&
      membership.has(fee.groupId) &&
      isEffective(fee.effectiveFrom, fee.effectiveTo, onDate)
  );
}

function review(
  reasons: PricingReviewReason[],
  explanation: string
): PricingResult {
  return {
    status: "review",
    source: "none",
    amountMinor: null,
    currency: null,
    frequency: null,
    groupId: null,
    groupName: null,
    discountMinor: 0,
    reviewReasons: reasons,
    explanation,
  };
}

function applyDiscount(
  baseMinor: number,
  discount: {
    kind: "percent_discount" | "fixed_discount";
    amountMinor: number | null;
    percentBps: number | null;
  }
): number {
  if (discount.kind === "percent_discount") {
    const percentBps = discount.percentBps ?? 0;
    if (percentBps < 0) {
      throw new Error("Discount percentage cannot be negative.");
    }
    const cut = percentOfMinor(baseMinor, percentBps);
    return Math.max(0, subtractMinor(baseMinor, cut));
  }
  const amountMinor = discount.amountMinor ?? 0;
  if (amountMinor < 0) {
    throw new Error("Fixed discount cannot be negative.");
  }
  return Math.max(0, subtractMinor(baseMinor, amountMinor));
}

export function applyMembershipDiscount(
  baseMinor: number,
  discount: {
    kind: "percent_discount" | "fixed_discount";
    amountMinor: number | null;
    percentBps: number | null;
  } | null
): { amountAfterDiscountMinor: number; discountMinor: number } {
  if (!discount) {
    return { amountAfterDiscountMinor: baseMinor, discountMinor: 0 };
  }
  const amountAfterDiscountMinor = applyDiscount(baseMinor, discount);
  return {
    amountAfterDiscountMinor,
    discountMinor: baseMinor - amountAfterDiscountMinor,
  };
}

export function resolveMembershipPrice(input: {
  onDate: string;
  memberGroupIds: readonly string[];
  groupFees: readonly GroupFeeConfig[];
  override: MemberOverride | null;
  familyDiscount: FamilyDiscount | null;
}): PricingResult {
  const override =
    input.override &&
    input.override.active &&
    isEffective(
      input.override.effectiveFrom,
      input.override.effectiveTo,
      input.onDate
    )
      ? input.override
      : null;

  if (override?.kind === "exemption") {
    return {
      status: "exempt",
      source: "exemption",
      amountMinor: 0,
      currency: override.currency,
      frequency: override.frequency,
      groupId: null,
      groupName: null,
      discountMinor: 0,
      reviewReasons: [],
      explanation: override.reason || "Explicit individual exemption.",
    };
  }

  if (override?.kind === "custom_fee" || override?.kind === "explicit_fee") {
    if (override.amountMinor === null || !override.currency || !override.frequency) {
      return review(
        ["override_conflict"],
        "Individual fee override is incomplete and requires review."
      );
    }
    if (override.amountMinor < 0) {
      return review(["override_conflict"], "Individual fee cannot be negative.");
    }
    return {
      status: "priced",
      source: override.kind,
      amountMinor: override.amountMinor,
      currency: assertCurrencyCode(override.currency),
      frequency: override.frequency,
      groupId: override.selectedGroupId,
      groupName: null,
      discountMinor: 0,
      reviewReasons: [],
      explanation:
        override.kind === "custom_fee"
          ? "Explicit individual custom fee."
          : "Explicit individual fee selection.",
    };
  }

  const applicable = applicableGroupFees(
    input.groupFees,
    input.memberGroupIds,
    input.onDate
  );

  if (applicable.length === 0) {
    return review(
      ["missing_price"],
      "No membership fee is configured for this member's groups."
    );
  }

  const currencies = new Set(applicable.map((fee) => assertCurrencyCode(fee.currency)));
  const frequencies = new Set(applicable.map((fee) => fee.frequency));
  if (currencies.size > 1) {
    return review(
      ["incompatible_currency"],
      "Applicable group fees use incompatible currencies and require review."
    );
  }
  if (frequencies.size > 1) {
    return review(
      ["incompatible_frequency"],
      "Applicable group fees use incompatible billing frequencies and require review."
    );
  }

  const highest = applicable.reduce((best, fee) =>
    fee.amountMinor > best.amountMinor ? fee : best
  );

  if (highest.amountMinor < 0) {
    return review(["missing_price"], "Configured group fee is invalid.");
  }

  let amountMinor = highest.amountMinor;
  let discountMinor = 0;
  let source: PricingResult["source"] = "highest_group_fee";
  let explanation = `Highest applicable group fee from ${highest.groupName}.`;

  if (override?.kind === "percent_discount" || override?.kind === "fixed_discount") {
    if (override.currency && assertCurrencyCode(override.currency) !== highest.currency) {
      return review(
        ["incompatible_currency"],
        "Individual discount currency does not match the group fee."
      );
    }
    if (
      (override.kind === "fixed_discount" && (override.amountMinor ?? 0) < 0) ||
      (override.kind === "percent_discount" && (override.percentBps ?? 0) < 0)
    ) {
      return review(["override_conflict"], "Discount cannot be negative.");
    }
    const discounted = applyMembershipDiscount(amountMinor, {
      kind: override.kind,
      amountMinor: override.amountMinor,
      percentBps: override.percentBps,
    });
    discountMinor = discounted.discountMinor;
    amountMinor = discounted.amountAfterDiscountMinor;
    source = "individual_discount";
    explanation = override.reason || "Approved individual discount.";
  } else if (
    input.familyDiscount &&
    input.familyDiscount.active &&
    isEffective(
      input.familyDiscount.effectiveFrom,
      input.familyDiscount.effectiveTo,
      input.onDate
    )
  ) {
    if (
      input.familyDiscount.currency &&
      assertCurrencyCode(input.familyDiscount.currency) !== highest.currency
    ) {
      return review(
        ["incompatible_currency"],
        "Family discount currency does not match the group fee."
      );
    }
    if (
      (input.familyDiscount.kind === "fixed_discount" &&
        (input.familyDiscount.amountMinor ?? 0) < 0) ||
      (input.familyDiscount.kind === "percent_discount" &&
        (input.familyDiscount.percentBps ?? 0) < 0)
    ) {
      return review(["override_conflict"], "Family discount cannot be negative.");
    }
    const discounted = applyMembershipDiscount(amountMinor, input.familyDiscount);
    discountMinor = discounted.discountMinor;
    amountMinor = discounted.amountAfterDiscountMinor;
    source = "family_discount";
    explanation = input.familyDiscount.reason || "Approved family discount.";
  }

  if (amountMinor === 0 && source === "highest_group_fee") {
    return review(
      ["zero_requires_approval"],
      "A zero group fee requires explicit configuration review."
    );
  }

  return {
    status: amountMinor === 0 && source !== "highest_group_fee" ? "priced" : "priced",
    source,
    amountMinor,
    currency: highest.currency,
    frequency: highest.frequency,
    groupId: highest.groupId,
    groupName: highest.groupName,
    discountMinor,
    reviewReasons: [],
    explanation,
  };
}
