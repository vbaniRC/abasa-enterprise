import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertPreviewCanGenerate,
  billingPeriodBounds,
  buildBillingPreview,
} from "./billing";
import { buildCurrencyDashboards } from "./dashboard";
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
