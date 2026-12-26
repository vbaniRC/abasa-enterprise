import { createHash } from "node:crypto";

import {
  calculateVat,
  type ClubVatConfiguration,
  type VatSuggestion,
  VAT_CONFIRMATION_REQUIRED,
} from "@/app/dashboard/payments/_lib/vat";
import {
  resolveMembershipPrice,
  type BillingFrequency,
  type FamilyDiscount,
  type GroupFeeConfig,
  type MemberOverride,
  type PricingResult,
} from "@/app/dashboard/payments/_lib/pricing";
import { addMinor, formatMoney } from "@/app/dashboard/payments/_lib/money";

export type BillingMemberInput = {
  memberId: number;
  firstName: string;
  lastName: string;
  active: boolean;
  groupIds: string[];
  override: MemberOverride | null;
  familyDiscount: FamilyDiscount | null;
  familyDiscountConflict?: boolean;
};

export const BILLING_SCOPES = ["individual", "group", "club"] as const;

export type BillingScopeKind = (typeof BILLING_SCOPES)[number];

export type BillingScope = {
  kind: BillingScopeKind;
  memberId: number | null;
  groupId: string | null;
  label: string;
};

export type BillingPreviewLine = {
  memberId: number;
  memberName: string;
  pricing: PricingResult;
  billable: boolean;
  exempt: boolean;
  noCharge: boolean;
  netAmountMinor: number;
  vatAmountMinor: number;
  grossAmountMinor: number;
};

export type BillingPreview = {
  clubId: string;
  scope: BillingScope;
  periodKey: string;
  frequency: BillingFrequency;
  periodStart: string;
  periodEnd: string;
  currency: string | null;
  membersConsidered: number;
  billableMembers: number;
  exemptMembers: number;
  noChargeMembers: number;
  reviewMembers: number;
  missingPriceWarnings: number;
  totalNetMinor: number;
  totalVatMinor: number;
  totalGrossMinor: number;
  validationErrors: string[];
  fingerprint: string;
  lines: BillingPreviewLine[];
};

export function selectMembersForBillingScope<
  T extends { memberId: number; groupIds: readonly string[] },
>(members: readonly T[], scope: BillingScope): T[] {
  if (scope.kind === "individual") {
    return members.filter((member) => member.memberId === scope.memberId);
  }
  if (scope.kind === "group") {
    return members.filter((member) => member.groupIds.includes(scope.groupId ?? ""));
  }
  return [...members];
}

export function previewCanGenerate(preview: BillingPreview): boolean {
  return (
    preview.validationErrors.length === 0 &&
    preview.reviewMembers === 0 &&
    preview.billableMembers > 0
  );
}

export function parseBillingScope(input: {
  scope?: string | null;
  memberId?: string | null;
  groupId?: string | null;
}): BillingScope | null {
  const kind = input.scope?.trim() ?? "";
  if (kind === "individual") {
    const memberId = Number(input.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) return null;
    return { kind, memberId, groupId: null, label: "Individual member" };
  }
  if (kind === "group") {
    const groupId = input.groupId?.trim() ?? "";
    if (!groupId) return null;
    return { kind, memberId: null, groupId, label: "Selected group" };
  }
  if (kind === "club") {
    return { kind, memberId: null, groupId: null, label: "Entire club" };
  }
  return null;
}

export function billingPeriodBounds(
  frequency: BillingFrequency,
  anchorDate: string
): { periodStart: string; periodEnd: string; periodKey: string } {
  const [yearText, monthText] = anchorDate.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (!year || !month) {
    throw new Error("Billing anchor date must be YYYY-MM-DD.");
  }

  if (frequency === "monthly") {
    const start = `${yearText}-${monthText}-01`;
    const endDate = new Date(Date.UTC(year, month, 0));
    const end = endDate.toISOString().slice(0, 10);
    return {
      periodStart: start,
      periodEnd: end,
      periodKey: `${yearText}-${monthText}`,
    };
  }

  if (frequency === "quarterly") {
    const quarter = Math.floor((month - 1) / 3) + 1;
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const start = `${yearText}-${String(startMonth).padStart(2, "0")}-01`;
    const endDate = new Date(Date.UTC(year, endMonth, 0));
    return {
      periodStart: start,
      periodEnd: endDate.toISOString().slice(0, 10),
      periodKey: `${yearText}-Q${quarter}`,
    };
  }

  if (frequency === "annually") {
    return {
      periodStart: `${yearText}-01-01`,
      periodEnd: `${yearText}-12-31`,
      periodKey: yearText,
    };
  }

  return {
    periodStart: anchorDate,
    periodEnd: anchorDate,
    periodKey: `once-${anchorDate}`,
  };
}

export function previewFingerprint(preview: Omit<BillingPreview, "fingerprint">): string {
  const payload = JSON.stringify({
    clubId: preview.clubId,
    scope: preview.scope,
    periodKey: preview.periodKey,
    frequency: preview.frequency,
    lines: preview.lines.map((line) => ({
      memberId: line.memberId,
      status: line.pricing.status,
      amount: line.grossAmountMinor,
      source: line.pricing.source,
      noCharge: line.noCharge,
    })),
    totals: [preview.totalNetMinor, preview.totalVatMinor, preview.totalGrossMinor],
  });
  return createHash("sha256").update(payload).digest("hex");
}

export function buildBillingPreview(input: {
  clubId: string;
  frequency: BillingFrequency;
  anchorDate: string;
  members: readonly BillingMemberInput[];
  groupFees: readonly GroupFeeConfig[];
  vat: ClubVatConfiguration | null;
  suggestion: VatSuggestion;
  scope?: BillingScope;
}): BillingPreview {
  const bounds = billingPeriodBounds(input.frequency, input.anchorDate);
  const validationErrors: string[] = [];

  if (!input.vat?.confirmed) {
    validationErrors.push(VAT_CONFIRMATION_REQUIRED);
  }

  const lines: BillingPreviewLine[] = [];
  let totalNetMinor = 0;
  let totalVatMinor = 0;
  let totalGrossMinor = 0;
  let billableMembers = 0;
  let exemptMembers = 0;
  let noChargeMembers = 0;
  let reviewMembers = 0;
  let missingPriceWarnings = 0;
  const currencies = new Set<string>();

  for (const member of input.members) {
    if (!member.active) continue;
    const overrideApplies =
      Boolean(member.override?.active) &&
      (member.override?.effectiveFrom ?? "") <= bounds.periodStart &&
      (!member.override?.effectiveTo || member.override.effectiveTo >= bounds.periodStart);
    if (member.familyDiscountConflict && !overrideApplies) {
      reviewMembers += 1;
      lines.push({
        memberId: member.memberId,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        pricing: {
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
        },
        billable: false,
        exempt: false,
        noCharge: false,
        netAmountMinor: 0,
        vatAmountMinor: 0,
        grossAmountMinor: 0,
      });
      continue;
    }
    const pricing = resolveMembershipPrice({
      onDate: bounds.periodStart,
      memberGroupIds: member.groupIds,
      groupFees: input.groupFees,
      override: member.override,
      familyDiscount: member.familyDiscount,
    });

    if (
      pricing.status !== "exempt" &&
      pricing.frequency &&
      pricing.frequency !== input.frequency
    ) {
      pricing.status = "review";
      pricing.reviewReasons = [...pricing.reviewReasons, "incompatible_frequency"];
      pricing.explanation =
        "Member fee frequency does not match the selected billing period.";
    }

    const memberName = `${member.firstName} ${member.lastName}`.trim();
    if (pricing.status === "review") {
      reviewMembers += 1;
      if (pricing.reviewReasons.includes("missing_price")) {
        missingPriceWarnings += 1;
      }
      lines.push({
        memberId: member.memberId,
        memberName,
        pricing,
        billable: false,
        exempt: false,
        noCharge: false,
        netAmountMinor: 0,
        vatAmountMinor: 0,
        grossAmountMinor: 0,
      });
      continue;
    }

    if (pricing.status === "exempt") {
      exemptMembers += 1;
      lines.push({
        memberId: member.memberId,
        memberName,
        pricing,
        billable: false,
        exempt: true,
        noCharge: false,
        netAmountMinor: 0,
        vatAmountMinor: 0,
        grossAmountMinor: 0,
      });
      continue;
    }

    if (!input.vat?.confirmed) {
      reviewMembers += 1;
      lines.push({
        memberId: member.memberId,
        memberName,
        pricing,
        billable: false,
        exempt: false,
        noCharge: false,
        netAmountMinor: 0,
        vatAmountMinor: 0,
        grossAmountMinor: 0,
      });
      continue;
    }

    const vat = calculateVat({
      amountMinor: pricing.amountMinor ?? 0,
      treatment: input.vat.treatment,
      rateBps: input.vat.rateBps,
      priceIncludesVat: input.vat.priceIncludesVat,
    });

    if (vat.grossAmountMinor === 0) {
      noChargeMembers += 1;
      lines.push({
        memberId: member.memberId,
        memberName,
        pricing: {
          ...pricing,
          explanation: `${pricing.explanation} A zero-value fee does not create a membership charge.`,
        },
        billable: false,
        exempt: false,
        noCharge: true,
        netAmountMinor: 0,
        vatAmountMinor: 0,
        grossAmountMinor: 0,
      });
      continue;
    }

    if (pricing.currency) currencies.add(pricing.currency);
    billableMembers += 1;
    totalNetMinor = addMinor(totalNetMinor, vat.taxableBaseMinor);
    totalVatMinor = addMinor(totalVatMinor, vat.vatAmountMinor);
    totalGrossMinor = addMinor(totalGrossMinor, vat.grossAmountMinor);

    lines.push({
      memberId: member.memberId,
      memberName,
      pricing,
      billable: true,
      exempt: false,
      noCharge: false,
      netAmountMinor: vat.taxableBaseMinor,
      vatAmountMinor: vat.vatAmountMinor,
      grossAmountMinor: vat.grossAmountMinor,
    });
  }

  if (currencies.size > 1) {
    validationErrors.push(
      "Preview contains more than one currency and cannot be totaled."
    );
  }

  const draft: Omit<BillingPreview, "fingerprint"> = {
    clubId: input.clubId,
    scope: input.scope ?? { kind: "club", memberId: null, groupId: null, label: "Entire club" },
    periodKey: bounds.periodKey,
    frequency: input.frequency,
    periodStart: bounds.periodStart,
    periodEnd: bounds.periodEnd,
    currency: currencies.size === 1 ? Array.from(currencies)[0] : null,
    membersConsidered: input.members.filter((member) => member.active).length,
    billableMembers,
    exemptMembers,
    noChargeMembers,
    reviewMembers,
    missingPriceWarnings,
    totalNetMinor,
    totalVatMinor,
    totalGrossMinor,
    validationErrors,
    lines,
  };

  return {
    ...draft,
    fingerprint: previewFingerprint(draft),
  };
}

export function assertPreviewCanGenerate(
  preview: BillingPreview,
  expectedFingerprint: string
): void {
  if (preview.fingerprint !== expectedFingerprint) {
    throw new Error("Billing preview is stale. Review the period again.");
  }
  if (preview.validationErrors.length > 0) {
    throw new Error(preview.validationErrors[0]);
  }
  if (preview.reviewMembers > 0) {
    throw new Error(
      preview.scope.kind === "club"
        ? "Resolve billing review items before generating charges."
        : "Resolve billing review items in the selected scope before generating charges."
    );
  }
  if (preview.billableMembers === 0) {
    throw new Error("No billable members are available for this period.");
  }
}

export function billingConfirmationText(preview: BillingPreview, locale = "en"): string {
  const amount = preview.currency
    ? formatMoney(preview.totalGrossMinor, preview.currency, locale)
    : "the previewed amount";
  const count = preview.billableMembers;
  const noun = count === 1 ? "membership charge" : "membership charges";
  if (preview.scope.kind === "individual") {
    const memberName = preview.lines[0]?.memberName ?? "the selected member";
    return `Generate ${count} ${noun} totaling ${amount} for ${memberName}?`;
  }
  if (preview.scope.kind === "group") {
    return `Generate ${count} ${noun} totaling ${amount} for ${preview.scope.label}?`;
  }
  return `Generate ${count} ${noun} totaling ${amount} for the entire club?`;
}
