import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveMembershipPrice, type GroupFeeConfig } from "./pricing";

const fees: GroupFeeConfig[] = [
  {
    groupId: "a",
    groupName: "Group A",
    amountMinor: 4000,
    currency: "EUR",
    frequency: "monthly",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    active: true,
  },
  {
    groupId: "b",
    groupName: "Group B",
    amountMinor: 6000,
    currency: "EUR",
    frequency: "monthly",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    active: true,
  },
  {
    groupId: "c",
    groupName: "Group C",
    amountMinor: 9000,
    currency: "EUR",
    frequency: "monthly",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    active: true,
  },
];

describe("membership payments pricing", () => {
  it("uses a single group fee", () => {
    const result = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["a"],
      groupFees: fees,
      override: null,
      familyDiscount: null,
    });
    assert.equal(result.amountMinor, 4000);
    assert.equal(result.source, "highest_group_fee");
  });

  it("charges the highest applicable group fee and does not sum", () => {
    const result = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["a", "c"],
      groupFees: fees,
      override: null,
      familyDiscount: null,
    });
    assert.equal(result.amountMinor, 9000);
    assert.equal(result.groupName, "Group C");
  });

  it("applies custom price, discounts, and exemption by priority", () => {
    const custom = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["a", "c"],
      groupFees: fees,
      override: {
        kind: "custom_fee",
        amountMinor: 2500,
        percentBps: null,
        currency: "EUR",
        frequency: "monthly",
        selectedGroupId: null,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        reason: "Board approved",
        active: true,
      },
      familyDiscount: null,
    });
    assert.equal(custom.amountMinor, 2500);

    const percent = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["c"],
      groupFees: fees,
      override: {
        kind: "percent_discount",
        amountMinor: null,
        percentBps: 1000,
        currency: "EUR",
        frequency: null,
        selectedGroupId: null,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        reason: "Sibling",
        active: true,
      },
      familyDiscount: null,
    });
    assert.equal(percent.amountMinor, 8100);

    const fixed = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["c"],
      groupFees: fees,
      override: {
        kind: "fixed_discount",
        amountMinor: 1500,
        percentBps: null,
        currency: "EUR",
        frequency: null,
        selectedGroupId: null,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        reason: "Hardship",
        active: true,
      },
      familyDiscount: null,
    });
    assert.equal(fixed.amountMinor, 7500);

    const exempt = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["c"],
      groupFees: fees,
      override: {
        kind: "exemption",
        amountMinor: null,
        percentBps: null,
        currency: "EUR",
        frequency: "monthly",
        selectedGroupId: null,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        reason: "Scholarship",
        active: true,
      },
      familyDiscount: null,
    });
    assert.equal(exempt.status, "exempt");
  });

  it("requires review for missing prices and incompatible currencies", () => {
    const missing = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["z"],
      groupFees: fees,
      override: null,
      familyDiscount: null,
    });
    assert.equal(missing.status, "review");
    assert.ok(missing.reviewReasons.includes("missing_price"));

    const mixed = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["a", "usd"],
      groupFees: [
        ...fees,
        {
          groupId: "usd",
          groupName: "USD Group",
          amountMinor: 5000,
          currency: "USD",
          frequency: "monthly",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          active: true,
        },
      ],
      override: null,
      familyDiscount: null,
    });
    assert.equal(mixed.status, "review");
    assert.ok(mixed.reviewReasons.includes("incompatible_currency"));
  });

  it("rejects a negative fixed discount", () => {
    const result = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["a"],
      groupFees: fees,
      override: {
        kind: "fixed_discount",
        amountMinor: -500,
        percentBps: null,
        currency: "EUR",
        frequency: "monthly",
        selectedGroupId: null,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        reason: "Invalid",
        active: true,
      },
      familyDiscount: null,
    });
    assert.equal(result.status, "review");
  });

  it("honors effective dates", () => {
    const result = resolveMembershipPrice({
      onDate: "2026-12-01",
      memberGroupIds: ["late"],
      groupFees: [
        {
          groupId: "late",
          groupName: "Late",
          amountMinor: 3000,
          currency: "EUR",
          frequency: "monthly",
          effectiveFrom: "2027-01-01",
          effectiveTo: null,
          active: true,
        },
      ],
      override: null,
      familyDiscount: null,
    });
    assert.equal(result.status, "review");
  });
});
