import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clubLocalDate,
  formatFeeAmount,
  formatFeeDate,
  resolveMemberFeeDisplay,
} from "./fee-display";
import type { GroupFeeConfig, MemberOverride } from "./pricing";

const seniorFee: GroupFeeConfig = {
  groupId: "senior-a",
  groupName: "Senior A",
  amountMinor: 12000,
  currency: "EUR",
  frequency: "monthly",
  effectiveFrom: "2027-01-01",
  effectiveTo: null,
  active: true,
};

const currentFee: GroupFeeConfig = {
  ...seniorFee,
  groupId: "current",
  groupName: "Current Group",
  amountMinor: 4000,
  effectiveFrom: "2026-01-01",
};

describe("membership fee display", () => {
  it("uses the club timezone for the current pricing date", () => {
    const lateUtc = new Date("2026-12-31T23:30:00.000Z");
    assert.equal(clubLocalDate(lateUtc, "UTC"), "2026-12-31");
    assert.equal(clubLocalDate(lateUtc, "Europe/Zagreb"), "2027-01-01");
  });

  it("shows a future group fee as upcoming and not currently payable", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "Europe/Zagreb",
      memberGroupIds: ["senior-a"],
      groupFees: [seniorFee],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(display.current.amountMinor, null);
    assert.equal(
      display.currentMessage,
      "No membership fee effective for the current period."
    );
    assert.equal(formatFeeAmount(display.upcoming!), "€120.00 / month");
    assert.equal(formatFeeDate(display.upcomingEffectiveFrom!), "01.01.2027");
    assert.equal(display.upcoming?.groupName, "Senior A");
    assert.equal(display.vatLabel, "VAT configuration requires confirmation");
  });

  it("shows a currently effective group fee without a review message", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "Europe/Zagreb",
      memberGroupIds: ["current"],
      groupFees: [currentFee],
      override: null,
      familyDiscounts: [],
      vat: {
        treatment: "VAT_NOT_APPLICABLE",
        category: null,
        rateBps: 0,
        exemptionReason: null,
        priceIncludesVat: false,
        confirmed: true,
        effectiveFrom: "2026-01-01",
        version: 1,
      },
    });
    assert.equal(formatFeeAmount(display.current), "€40.00 / month");
    assert.equal(display.currentMessage, "€40.00 / month");
    assert.equal(display.upcoming, null);
    assert.equal(display.vatLabel, "VAT not applicable");
  });

  it("selects the highest applicable future group fee", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "Europe/Zagreb",
      memberGroupIds: ["senior-a", "junior"],
      groupFees: [
        seniorFee,
        {
          ...seniorFee,
          groupId: "junior",
          groupName: "Junior",
          amountMinor: 8000,
        },
      ],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(display.upcoming?.amountMinor, 12000);
    assert.equal(display.upcoming?.groupName, "Senior A");
    assert.equal(display.upcomingEffectiveFrom, "2027-01-01");
  });

  it("lets an individual override take precedence over a future group fee", () => {
    const override: MemberOverride = {
      kind: "custom_fee",
      amountMinor: 9000,
      percentBps: null,
      currency: "EUR",
      frequency: "monthly",
      selectedGroupId: null,
      effectiveFrom: "2027-01-01",
      effectiveTo: null,
      reason: "Board approved",
      active: true,
    };
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "Europe/Zagreb",
      memberGroupIds: ["senior-a"],
      groupFees: [seniorFee],
      override,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(display.upcoming?.amountMinor, 9000);
    assert.equal(display.upcoming?.source, "custom_fee");
  });

  it("does not invent an amount when no current or future fee exists", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "Europe/Zagreb",
      memberGroupIds: ["senior-a"],
      groupFees: [],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(display.currentMessage, "No membership fee is configured.");
    assert.equal(display.upcoming, null);
    assert.equal(display.current.amountMinor, null);
  });

  it("keeps an unconfirmed VAT warning while still showing a future fee", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "Europe/Zagreb",
      memberGroupIds: ["senior-a"],
      groupFees: [seniorFee],
      override: null,
      familyDiscounts: [],
      vat: {
        treatment: "VAT_APPLICABLE",
        category: null,
        rateBps: 0,
        exemptionReason: null,
        priceIncludesVat: false,
        confirmed: false,
        effectiveFrom: "2026-01-01",
        version: 1,
      },
    });
    assert.equal(display.vatLabel, "VAT configuration requires confirmation");
    assert.equal(display.upcoming?.amountMinor, 12000);
  });

  it("keeps a genuine pricing conflict visible", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "UTC",
      memberGroupIds: ["a", "b"],
      groupFees: [
        { ...currentFee, groupId: "a", groupName: "A", currency: "EUR" },
        { ...currentFee, groupId: "b", groupName: "B", currency: "USD" },
      ],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.match(display.currentMessage, /incompatible currencies/);
    assert.equal(display.current.amountMinor, null);
  });

  it("shows a future pricing conflict instead of a later fee", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "UTC",
      memberGroupIds: ["a", "b"],
      groupFees: [
        {
          ...seniorFee,
          groupId: "a",
          groupName: "A",
          currency: "EUR",
          effectiveTo: "2027-03-31",
        },
        {
          ...seniorFee,
          groupId: "b",
          groupName: "B",
          amountMinor: 9000,
          currency: "USD",
        },
      ],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(
      display.currentMessage,
      "No membership fee effective for the current period."
    );
    assert.equal(display.upcoming?.status, "review");
    assert.match(display.upcomingMessage ?? "", /incompatible currencies/);
    assert.equal(display.upcomingEffectiveFrom, "2027-01-01");
    assert.equal(display.upcoming?.amountMinor, null);
  });

  it("does not say no fee is configured when the next change is a conflict", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "UTC",
      memberGroupIds: ["a", "b"],
      groupFees: [
        { ...seniorFee, groupId: "a", groupName: "A", currency: "EUR" },
        {
          ...seniorFee,
          groupId: "b",
          groupName: "B",
          amountMinor: 9000,
          currency: "USD",
        },
      ],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(
      display.currentMessage,
      "No membership fee effective for the current period."
    );
    assert.match(display.upcomingMessage ?? "", /incompatible currencies/);
    assert.equal(display.upcomingEffectiveFrom, "2027-01-01");
  });

  it("shows an upcoming conflict after a current fee", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "UTC",
      memberGroupIds: ["a", "b"],
      groupFees: [
        { ...currentFee, groupId: "a", groupName: "A", currency: "EUR" },
        {
          ...seniorFee,
          groupId: "b",
          groupName: "B",
          amountMinor: 9000,
          currency: "USD",
        },
      ],
      override: null,
      familyDiscounts: [],
      vat: null,
    });
    assert.equal(display.currentMessage, "€40.00 / month");
    assert.match(display.upcomingMessage ?? "", /incompatible currencies/);
    assert.equal(display.upcomingEffectiveFrom, "2027-01-01");
  });

  it("shows a later conflict when the review reason stays the same", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "UTC",
      memberGroupIds: ["a", "b"],
      groupFees: [
        { ...currentFee, groupId: "a", groupName: "A", currency: "EUR" },
        {
          ...currentFee,
          groupId: "b",
          groupName: "B",
          amountMinor: 9000,
          currency: "USD",
          effectiveTo: "2026-12-31",
        },
      ],
      override: {
        kind: "percent_discount",
        amountMinor: null,
        percentBps: 1000,
        currency: "USD",
        frequency: "monthly",
        selectedGroupId: null,
        effectiveFrom: "2027-01-01",
        effectiveTo: "2027-05-31",
        reason: "Board approved",
        active: true,
      },
      familyDiscounts: [],
      vat: null,
    });
    assert.match(display.currentMessage, /incompatible currencies/);
    assert.equal(
      display.upcomingMessage,
      "Individual discount currency does not match the group fee."
    );
    assert.equal(display.upcomingEffectiveFrom, "2027-01-01");
    assert.equal(display.upcoming?.amountMinor, null);
  });

  it("ignores a discount reason change when the payable fee stays the same", () => {
    const display = resolveMemberFeeDisplay({
      now: new Date("2026-12-25T12:00:00.000Z"),
      timeZone: "UTC",
      memberGroupIds: ["a"],
      groupFees: [
        {
          ...currentFee,
          groupId: "a",
          groupName: "A",
          amountMinor: 10000,
          effectiveTo: "2027-05-31",
        },
        {
          ...seniorFee,
          groupId: "a",
          groupName: "A",
          effectiveFrom: "2027-06-01",
        },
      ],
      override: null,
      familyDiscounts: [
        {
          kind: "percent_discount",
          amountMinor: null,
          percentBps: 1000,
          currency: "EUR",
          effectiveFrom: "2026-01-01",
          effectiveTo: "2026-12-31",
          reason: "Sibling",
          active: true,
        },
        {
          kind: "percent_discount",
          amountMinor: null,
          percentBps: 1000,
          currency: "EUR",
          effectiveFrom: "2027-01-01",
          effectiveTo: null,
          reason: "Board renewal",
          active: true,
        },
      ],
      vat: null,
    });
    assert.equal(display.current.amountMinor, 9000);
    assert.equal(display.upcoming?.amountMinor, 10800);
    assert.equal(display.upcomingEffectiveFrom, "2027-06-01");
  });
});
