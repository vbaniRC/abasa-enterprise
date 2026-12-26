import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertPreviewCanGenerate,
  billingConfirmationText,
  billingPeriodBounds,
  buildBillingPreview,
  parseBillingScope,
  previewCanGenerate,
  selectMembersForBillingScope,
} from "./billing";
import { buildCurrencyDashboards } from "./dashboard";
import { formatMoney } from "./money";
import { canTransitionChargeStatus, deriveChargeStatus } from "./status";

const vat = {
  treatment: "VAT_NOT_APPLICABLE" as const,
  category: null,
  rateBps: 0,
  exemptionReason: null,
  priceIncludesVat: false,
  confirmed: true,
  effectiveFrom: "2026-01-01",
  version: 1,
};

const suggestion = {
  countryCode: "HR",
  classification: "amateur" as const,
  suggestedTreatment: "VAT_NOT_APPLICABLE" as const,
  suggestedRateBps: null,
  verified: false,
  message: "VAT configuration requires confirmation.",
  sourceReference: null,
  lastVerifiedOn: null,
};

describe("membership payments billing", () => {
  it("builds monthly period identity", () => {
    assert.deepEqual(billingPeriodBounds("monthly", "2026-12-24"), {
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      periodKey: "2026-12",
    });
  });

  it("previews monthly charges without writing records", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2026-12-01",
      members: [
        {
          memberId: 1,
          firstName: "Ana",
          lastName: "Kovac",
          active: true,
          groupIds: ["a", "c"],
          override: null,
          familyDiscount: null,
        },
      ],
      groupFees: [
        {
          groupId: "a",
          groupName: "A",
          amountMinor: 4000,
          currency: "EUR",
          frequency: "monthly",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          active: true,
        },
        {
          groupId: "c",
          groupName: "C",
          amountMinor: 9000,
          currency: "EUR",
          frequency: "monthly",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          active: true,
        },
      ],
      vat,
      suggestion,
    });

    assert.equal(preview.billableMembers, 1);
    assert.equal(preview.totalGrossMinor, 9000);
    assert.equal(preview.lines[0]?.grossAmountMinor, 9000);
    assertPreviewCanGenerate(preview, preview.fingerprint);
  });

  it("rejects a stale preview fingerprint", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2026-12-01",
      members: [],
      groupFees: [],
      vat,
      suggestion,
    });
    assert.throws(() => assertPreviewCanGenerate(preview, "stale"));
  });

  it("keeps an exemption billable across billing frequencies", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "quarterly",
      anchorDate: "2026-12-01",
      members: [
        {
          memberId: 1,
          firstName: "Ana",
          lastName: "Kovac",
          active: true,
          groupIds: ["a"],
          override: {
            kind: "exemption",
            amountMinor: null,
            percentBps: null,
            currency: "EUR",
            frequency: "monthly",
            selectedGroupId: null,
            effectiveFrom: "2026-01-01",
            effectiveTo: null,
            reason: "Approved exemption",
            active: true,
          },
          familyDiscount: null,
        },
      ],
      groupFees: [],
      vat,
      suggestion,
    });
    assert.equal(preview.exemptMembers, 1);
    assert.equal(preview.reviewMembers, 0);
  });

  it("keeps an individual exemption when family discounts conflict", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2026-12-01",
      members: [
        {
          memberId: 1,
          firstName: "Ana",
          lastName: "Kovac",
          active: true,
          groupIds: ["a"],
          override: {
            kind: "exemption",
            amountMinor: null,
            percentBps: null,
            currency: "EUR",
            frequency: null,
            selectedGroupId: null,
            effectiveFrom: "2026-01-01",
            effectiveTo: null,
            reason: "Approved exemption",
            active: true,
          },
          familyDiscount: null,
          familyDiscountConflict: true,
        },
      ],
      groupFees: [],
      vat,
      suggestion,
    });
    assert.equal(preview.exemptMembers, 1);
    assert.equal(preview.reviewMembers, 0);
  });

  it("applies a family discount in the billing preview", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2026-12-01",
      members: [
        {
          memberId: 1,
          firstName: "Ana",
          lastName: "Kovac",
          active: true,
          groupIds: ["a"],
          override: null,
          familyDiscount: {
            kind: "fixed_discount",
            amountMinor: 1000,
            percentBps: null,
            currency: "EUR",
            effectiveFrom: "2026-01-01",
            effectiveTo: null,
            reason: "Sibling discount",
            active: true,
          },
        },
      ],
      groupFees: [
        {
          groupId: "a",
          groupName: "A",
          amountMinor: 4000,
          currency: "EUR",
          frequency: "monthly",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          active: true,
        },
      ],
      vat,
      suggestion,
    });
    assert.equal(preview.lines[0]?.pricing.source, "family_discount");
    assert.equal(preview.totalGrossMinor, 3000);
  });

  it("counts unpaid charges past the due date as overdue", () => {
    const [dashboard] = buildCurrencyDashboards({
      today: "2026-12-20",
      charges: [
        {
          currency: "EUR",
          grossAmountMinor: 4000,
          allocatedMinor: 0,
          status: "OPEN",
          dueOn: "2026-12-15",
          vatAmountMinor: 0,
        },
      ],
      payments: [],
    });
    assert.equal(dashboard.overdueMinor, 4000);
  });

  it("derives charge statuses from allocations", () => {
    assert.equal(
      deriveChargeStatus({
        current: "OPEN",
        grossAmountMinor: 9000,
        allocatedMinor: 4000,
        dueOn: "2026-12-15",
        today: "2026-12-10",
      }),
      "PARTIALLY_PAID"
    );
    assert.equal(canTransitionChargeStatus("PAID", "OPEN"), false);
    assert.equal(canTransitionChargeStatus("OPEN", "PAID"), true);
  });
});

const paolaGroups = [
  {
    groupId: "seniorke-a",
    groupName: "SENIORKE A",
    amountMinor: 12000,
    currency: "EUR",
    frequency: "monthly" as const,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    active: true,
  },
  {
    groupId: "seniorke-b",
    groupName: "SENIORKE B",
    amountMinor: 9000,
    currency: "EUR",
    frequency: "monthly" as const,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    active: true,
  },
];

const paola = {
  memberId: 6,
  firstName: "Paola",
  lastName: "Crevatini Rebsamen",
  active: true,
  groupIds: ["seniorke-a", "seniorke-b"],
  override: {
    kind: "percent_discount" as const,
    amountMinor: null,
    percentBps: 5000,
    currency: "EUR",
    frequency: null,
    selectedGroupId: null,
    effectiveFrom: "2027-01-01",
    effectiveTo: null,
    reason: "Test",
    active: true,
  },
  familyDiscount: null,
};

describe("selective membership billing", () => {
  it("requires an explicit billing scope", () => {
    assert.equal(parseBillingScope({}), null);
    assert.equal(parseBillingScope({ scope: "individual" }), null);
    assert.equal(parseBillingScope({ scope: "group" }), null);
    assert.deepEqual(parseBillingScope({ scope: "club" }), {
      kind: "club",
      memberId: null,
      groupId: null,
      label: "Entire club",
    });
  });

  it("bills one selected member at the discounted highest group fee", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      scope: { kind: "individual", memberId: 6, groupId: null, label: "Paola Crevatini Rebsamen" },
      members: [paola],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.equal(preview.billableMembers, 1);
    assert.equal(preview.totalGrossMinor, 6000);
    assert.equal(preview.totalVatMinor, 0);
    assert.equal(preview.lines[0]?.memberId, 6);
    assert.equal(preview.lines[0]?.pricing.source, "individual_discount");
    assertPreviewCanGenerate(preview, preview.fingerprint);
    assert.equal(
      billingConfirmationText(preview, "en"),
      `Generate 1 membership charge totaling ${formatMoney(6000, "EUR", "en")} for Paola Crevatini Rebsamen?`
    );
  });

  it("does not let unrelated review members block individual billing", () => {
    const clubPreview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      members: [
        paola,
        {
          memberId: 99,
          firstName: "No",
          lastName: "Price",
          active: true,
          groupIds: [],
          override: null,
          familyDiscount: null,
        },
      ],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.equal(clubPreview.reviewMembers, 1);
    assert.throws(() => assertPreviewCanGenerate(clubPreview, clubPreview.fingerprint));

    const scoped = selectMembersForBillingScope(
      [
        paola,
        {
          memberId: 99,
          firstName: "No",
          lastName: "Price",
          active: true,
          groupIds: [],
          override: null,
          familyDiscount: null,
        },
      ],
      { kind: "individual", memberId: 6, groupId: null, label: "Paola" }
    );
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      scope: { kind: "individual", memberId: 6, groupId: null, label: "Paola Crevatini Rebsamen" },
      members: scoped,
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.equal(preview.reviewMembers, 0);
    assert.equal(preview.billableMembers, 1);
    assert.equal(previewCanGenerate(preview), true);
  });

  it("classifies a zero custom fee as no charge", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      scope: { kind: "individual", memberId: 4, groupId: null, label: "Nika" },
      members: [
        {
          memberId: 4,
          firstName: "Nika",
          lastName: "Crevatini",
          active: true,
          groupIds: ["seniorke-a"],
          override: {
            kind: "custom_fee",
            amountMinor: 0,
            percentBps: null,
            currency: "EUR",
            frequency: "monthly",
            selectedGroupId: null,
            effectiveFrom: "2026-01-01",
            effectiveTo: null,
            reason: "Zero custom fee",
            active: true,
          },
          familyDiscount: null,
        },
      ],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.equal(preview.billableMembers, 0);
    assert.equal(preview.noChargeMembers, 1);
    assert.equal(preview.lines[0]?.noCharge, true);
    assert.equal(previewCanGenerate(preview), false);
    assert.throws(() => assertPreviewCanGenerate(preview, preview.fingerprint));
  });

  it("keeps a custom fee billable when the amount is positive", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      members: [
        {
          memberId: 8,
          firstName: "Custom",
          lastName: "Fee",
          active: true,
          groupIds: [],
          override: {
            kind: "custom_fee",
            amountMinor: 4500,
            percentBps: null,
            currency: "EUR",
            frequency: "monthly",
            selectedGroupId: null,
            effectiveFrom: "2026-01-01",
            effectiveTo: null,
            reason: "Custom",
            active: true,
          },
          familyDiscount: null,
        },
      ],
      groupFees: [],
      vat,
      suggestion,
    });
    assert.equal(preview.totalGrossMinor, 4500);
    assert.equal(preview.billableMembers, 1);
  });

  it("skips inactive members and reports a missing price for review", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      members: [
        {
          memberId: 10,
          firstName: "Inactive",
          lastName: "Member",
          active: false,
          groupIds: ["seniorke-a"],
          override: null,
          familyDiscount: null,
        },
        {
          memberId: 11,
          firstName: "Missing",
          lastName: "Price",
          active: true,
          groupIds: [],
          override: null,
          familyDiscount: null,
        },
      ],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.equal(preview.membersConsidered, 1);
    assert.equal(preview.reviewMembers, 1);
    assert.equal(preview.missingPriceWarnings, 1);
    assert.equal(preview.billableMembers, 0);
  });

  it("bills a selected group once per member and ignores members outside the group", () => {
    const members = [
      paola,
      {
        memberId: 7,
        firstName: "Jo",
        lastName: "Josipa",
        active: true,
        groupIds: ["seniorke-a"],
        override: null,
        familyDiscount: null,
      },
      {
        memberId: 20,
        firstName: "Other",
        lastName: "Group",
        active: true,
        groupIds: ["seniorke-b"],
        override: null,
        familyDiscount: null,
      },
      {
        memberId: 21,
        firstName: "Missing",
        lastName: "Price",
        active: true,
        groupIds: ["empty-group"],
        override: null,
        familyDiscount: null,
      },
    ];
    const scoped = selectMembersForBillingScope(members, {
      kind: "group",
      memberId: null,
      groupId: "seniorke-a",
      label: "SENIORKE A",
    });
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      scope: { kind: "group", memberId: null, groupId: "seniorke-a", label: "SENIORKE A" },
      members: scoped,
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.deepEqual(
      preview.lines.map((line) => line.memberId).sort((a, b) => a - b),
      [6, 7]
    );
    assert.equal(preview.lines.find((line) => line.memberId === 6)?.grossAmountMinor, 6000);
    assert.equal(preview.lines.find((line) => line.memberId === 7)?.grossAmountMinor, 12000);
    assert.equal(preview.totalGrossMinor, 18000);
    assert.equal(
      billingConfirmationText(preview, "en"),
      `Generate 2 membership charges totaling ${formatMoney(18000, "EUR", "en")} for SENIORKE A?`
    );
  });

  it("returns an empty preview for an empty group", () => {
    const preview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      scope: { kind: "group", memberId: null, groupId: "empty", label: "Empty" },
      members: [],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.equal(preview.membersConsidered, 0);
    assert.equal(previewCanGenerate(preview), false);
  });

  it("changes the fingerprint when the billing scope changes", () => {
    const clubPreview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      members: [paola],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    const individualPreview = buildBillingPreview({
      clubId: "club-a",
      frequency: "monthly",
      anchorDate: "2027-01-15",
      scope: { kind: "individual", memberId: 6, groupId: null, label: "Paola Crevatini Rebsamen" },
      members: [paola],
      groupFees: paolaGroups,
      vat,
      suggestion,
    });
    assert.notEqual(clubPreview.fingerprint, individualPreview.fingerprint);
    assert.throws(() => assertPreviewCanGenerate(individualPreview, clubPreview.fingerprint));
  });
});
