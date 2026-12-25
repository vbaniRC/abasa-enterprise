import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calculateVat,
  canGenerateTaxInclusiveCharge,
  selectVatConfigurationForDate,
  suggestVatConfiguration,
  VAT_CONFIRMATION_REQUIRED,
  vatRateDiffersFromSuggestion,
} from "./vat";

describe("membership payments VAT", () => {
  it("suggests amateur and professional defaults without inventing rates", () => {
    const amateur = suggestVatConfiguration({
      countryCode: "HR",
      classification: "amateur",
      catalog: [],
      onDate: "2026-12-01",
    });
    assert.equal(amateur.suggestedTreatment, "VAT_NOT_APPLICABLE");
    assert.equal(amateur.suggestedRateBps, null);
    assert.equal(amateur.message, VAT_CONFIRMATION_REQUIRED);

    const professional = suggestVatConfiguration({
      countryCode: "HR",
      classification: "professional",
      catalog: [],
      onDate: "2026-12-01",
    });
    assert.equal(professional.suggestedTreatment, "VAT_APPLICABLE");
    assert.equal(professional.verified, false);
  });

  it("matches stored country names to catalog codes", () => {
    const suggestion = suggestVatConfiguration({
      countryCode: "Croatia",
      classification: "professional",
      catalog: [
        {
          countryCode: "HR",
          vatCategory: "standard",
          suggestedRateBps: 2500,
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          sourceReference: "verified-fixture",
          lastVerifiedOn: "2026-01-02",
          validityStatus: "verified",
        },
      ],
      onDate: "2026-12-01",
    });
    assert.equal(suggestion.countryCode, "HR");
    assert.equal(suggestion.verified, true);
    assert.equal(suggestion.suggestedRateBps, 2500);
  });

  it("uses only verified catalog rows", () => {
    const suggestion = suggestVatConfiguration({
      countryCode: "DE",
      classification: "professional",
      catalog: [
        {
          countryCode: "DE",
          vatCategory: "standard",
          suggestedRateBps: 1900,
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          sourceReference: "verified-fixture",
          lastVerifiedOn: "2026-01-02",
          validityStatus: "verified",
        },
      ],
      onDate: "2026-12-01",
    });
    assert.equal(suggestion.verified, true);
    assert.equal(suggestion.suggestedRateBps, 1900);
  });

  it("calculates exclusive, inclusive, exempt, zero-rated, and non-applicable VAT", () => {
    assert.deepEqual(
      calculateVat({
        amountMinor: 10000,
        treatment: "VAT_APPLICABLE",
        rateBps: 2500,
        priceIncludesVat: false,
      }),
      {
        treatment: "VAT_APPLICABLE",
        rateBps: 2500,
        priceIncludesVat: false,
        taxableBaseMinor: 10000,
        vatAmountMinor: 2500,
        grossAmountMinor: 12500,
      }
    );

    const inclusive = calculateVat({
      amountMinor: 12500,
      treatment: "VAT_APPLICABLE",
      rateBps: 2500,
      priceIncludesVat: true,
    });
    assert.equal(inclusive.taxableBaseMinor, 10000);
    assert.equal(inclusive.vatAmountMinor, 2500);

    assert.equal(
      calculateVat({
        amountMinor: 4000,
        treatment: "VAT_EXEMPT",
        rateBps: 2500,
        priceIncludesVat: false,
      }).vatAmountMinor,
      0
    );
    assert.equal(
      calculateVat({
        amountMinor: 4000,
        treatment: "ZERO_RATED",
        rateBps: 0,
        priceIncludesVat: false,
      }).treatment,
      "ZERO_RATED"
    );
    assert.equal(
      calculateVat({
        amountMinor: 4000,
        treatment: "VAT_NOT_APPLICABLE",
        rateBps: 0,
        priceIncludesVat: false,
      }).treatment,
      "VAT_NOT_APPLICABLE"
    );
  });

  it("ignores a VAT configuration before its effective date", () => {
    const selected = selectVatConfigurationForDate(
      {
        treatment: "VAT_APPLICABLE",
        category: "standard",
        rateBps: 2500,
        exemptionReason: null,
        priceIncludesVat: false,
        confirmed: true,
        effectiveFrom: "2027-01-01",
        version: 2,
      },
      [
        {
          treatment: "VAT_NOT_APPLICABLE",
          category: null,
          rateBps: 0,
          exemptionReason: null,
          priceIncludesVat: false,
          confirmed: true,
          effectiveFrom: "2026-01-01",
          version: 1,
        },
      ],
      "2026-12-01"
    );
    assert.equal(selected?.treatment, "VAT_NOT_APPLICABLE");
    assert.equal(selected?.version, 1);
  });

  it("blocks tax-inclusive charges from unverified suggested rates", () => {
    assert.equal(
      canGenerateTaxInclusiveCharge({
        confirmed: false,
        treatment: "VAT_APPLICABLE",
        suggestionVerified: false,
        usingSuggestedRate: true,
      }),
      false
    );
    assert.equal(vatRateDiffersFromSuggestion(2000, 1900), true);
  });
});
