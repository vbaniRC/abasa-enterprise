import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import { buildBillingPreview } from "./billing";
import { vatCalculatorMessages } from "./vat-calculator-i18n";
import {
  defaultVatCalculatorFee,
  simulateVatCalculator,
  VAT_CALCULATOR_DEFAULTS,
  type VatCalculatorInput,
} from "./vat-calculator";

function input(overrides: Partial<VatCalculatorInput> = {}): VatCalculatorInput {
  return {
    fee: VAT_CALCULATOR_DEFAULTS.fee,
    currency: "EUR",
    treatment: VAT_CALCULATOR_DEFAULTS.treatment,
    rate: VAT_CALCULATOR_DEFAULTS.rate,
    priceIncludesVat: VAT_CALCULATOR_DEFAULTS.priceIncludesVat,
    discountKind: VAT_CALCULATOR_DEFAULTS.discountKind,
    discountValue: VAT_CALCULATOR_DEFAULTS.discountValue,
    ...overrides,
  };
}

function billingPreview(options: {
  amountMinor: number;
  treatment: "VAT_APPLICABLE" | "VAT_EXEMPT" | "VAT_NOT_APPLICABLE" | "ZERO_RATED";
  rateBps: number;
  priceIncludesVat: boolean;
  override?: {
    kind: "percent_discount" | "fixed_discount";
    amountMinor: number | null;
    percentBps: number | null;
  } | null;
}) {
  return buildBillingPreview({
    clubId: "club-a",
    frequency: "monthly",
    anchorDate: "2026-12-01",
    members: [
      {
        memberId: 1,
        firstName: "Test",
        lastName: "Member",
        active: true,
        groupIds: ["g1"],
        override: options.override
          ? {
              kind: options.override.kind,
              amountMinor: options.override.amountMinor,
              percentBps: options.override.percentBps,
              currency: "EUR",
              frequency: null,
              selectedGroupId: null,
              effectiveFrom: "2026-01-01",
              effectiveTo: null,
              reason: "Calculator consistency",
              active: true,
            }
          : null,
        familyDiscount: null,
      },
    ],
    groupFees: [
      {
        groupId: "g1",
        groupName: "Group",
        amountMinor: options.amountMinor,
        currency: "EUR",
        frequency: "monthly",
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        active: true,
      },
    ],
    vat: {
      treatment: options.treatment,
      category: "standard",
      rateBps: options.rateBps,
      exemptionReason: null,
      priceIncludesVat: options.priceIncludesVat,
      confirmed: true,
      effectiveFrom: "2026-01-01",
      version: 1,
    },
    suggestion: {
      countryCode: "HR",
      classification: "professional",
      suggestedTreatment: "VAT_APPLICABLE",
      suggestedRateBps: 2500,
      verified: true,
      message: "Verified",
      sourceReference: "fixture",
      lastVerifiedOn: "2026-01-02",
    },
  });
}

describe("VAT calculator simulation", () => {
  it("uses a currency-scale example fee for zero-decimal currencies", () => {
    assert.equal(defaultVatCalculatorFee("EUR"), "100.00");
    assert.equal(defaultVatCalculatorFee("JPY"), "100");
    assert.equal(defaultVatCalculatorFee("KWD"), "100.000");

    const jpy = simulateVatCalculator(
      input({ fee: defaultVatCalculatorFee("JPY"), currency: "JPY" })
    );
    assert.equal(jpy.ok, true);
    if (!jpy.ok) return;
    assert.equal(jpy.enteredFeeMinor, 100);
    assert.equal(jpy.selected.netMinor, 100);
    assert.equal(jpy.selected.vatMinor, 25);
    assert.equal(jpy.selected.grossMinor, 125);

    assert.deepEqual(
      simulateVatCalculator(input({ fee: "100.00", currency: "JPY" })),
      { ok: false, errors: ["invalid_fee"] }
    );
  });

  it("calculates exclusive 25% VAT from a €100 fee", () => {
    const result = simulateVatCalculator(input({ priceIncludesVat: false }));
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.selected.netMinor, 10000);
    assert.equal(result.selected.vatMinor, 2500);
    assert.equal(result.selected.grossMinor, 12500);
  });

  it("extracts inclusive 25% VAT from a €100 fee", () => {
    const result = simulateVatCalculator(input({ priceIncludesVat: true }));
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.selected.netMinor, 8000);
    assert.equal(result.selected.vatMinor, 2000);
    assert.equal(result.selected.grossMinor, 10000);
  });

  it("returns zero VAT for exempt, not applicable, and zero-rated treatments", () => {
    for (const treatment of ["VAT_EXEMPT", "VAT_NOT_APPLICABLE", "ZERO_RATED"] as const) {
      const result = simulateVatCalculator(input({ treatment, priceIncludesVat: true }));
      assert.equal(result.ok, true);
      if (!result.ok) return;
      assert.equal(result.selected.vatMinor, 0);
      assert.equal(result.selected.grossMinor, 10000);
      assert.equal(result.comparisonChangesAmounts, false);
    }
  });

  it("applies fixed and percentage discounts with the billing discount rules", () => {
    const fixed = simulateVatCalculator(
      input({ discountKind: "fixed_discount", discountValue: "20.00" })
    );
    assert.equal(fixed.ok, true);
    if (!fixed.ok) return;
    assert.equal(fixed.discountMinor, 2000);
    assert.equal(fixed.amountAfterDiscountMinor, 8000);
    assert.equal(fixed.selected.netMinor, 8000);
    assert.equal(fixed.selected.vatMinor, 2000);
    assert.equal(fixed.selected.grossMinor, 10000);

    const percent = simulateVatCalculator(
      input({
        discountKind: "percent_discount",
        discountValue: "10",
        priceIncludesVat: true,
      })
    );
    assert.equal(percent.ok, true);
    if (!percent.ok) return;
    assert.equal(percent.amountAfterDiscountMinor, 9000);
    assert.equal(percent.selected.netMinor, 7200);
    assert.equal(percent.selected.vatMinor, 1800);
    assert.equal(percent.selected.grossMinor, 9000);
  });

  it("handles zero and small fractional amounts without floating-point drift", () => {
    const zero = simulateVatCalculator(input({ fee: "0.00" }));
    assert.equal(zero.ok, true);
    if (!zero.ok) return;
    assert.equal(zero.selected.netMinor, 0);
    assert.equal(zero.selected.vatMinor, 0);
    assert.equal(zero.selected.grossMinor, 0);

    const fractional = simulateVatCalculator(input({ fee: "0.01" }));
    assert.equal(fractional.ok, true);
    if (!fractional.ok) return;
    assert.equal(fractional.enteredFeeMinor, 1);
    assert.equal(fractional.selected.vatMinor, 0);
    assert.equal(fractional.selected.grossMinor, 1);
  });

  it("rounds half away from zero", () => {
    const result = simulateVatCalculator(input({ fee: "0.01", rate: "50" }));
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.selected.vatMinor, 1);
    assert.equal(result.selected.grossMinor, 2);
  });

  it("rejects invalid, negative, and extreme inputs", () => {
    assert.deepEqual(simulateVatCalculator(input({ fee: "abc" })), {
      ok: false,
      errors: ["invalid_fee"],
    });
    assert.deepEqual(simulateVatCalculator(input({ fee: "-1.00" })), {
      ok: false,
      errors: ["negative_fee"],
    });
    assert.deepEqual(simulateVatCalculator(input({ fee: "1.234" })), {
      ok: false,
      errors: ["invalid_fee"],
    });
    assert.deepEqual(simulateVatCalculator(input({ rate: "101" })), {
      ok: false,
      errors: ["invalid_rate"],
    });
    assert.deepEqual(
      simulateVatCalculator(input({ discountKind: "fixed_discount", discountValue: "-5" })),
      { ok: false, errors: ["negative_discount"] }
    );
    assert.equal(
      simulateVatCalculator(input({ fee: "900719925474099.99" })).ok,
      false
    );
  });

  it("clamps discounts so the final charge cannot become negative", () => {
    const result = simulateVatCalculator(
      input({ discountKind: "fixed_discount", discountValue: "150.00" })
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.amountAfterDiscountMinor, 0);
    assert.equal(result.selected.grossMinor, 0);
  });

  it("matches the billing engine for equivalent exclusive, inclusive, and discounted inputs", () => {
    const exclusive = simulateVatCalculator(input());
    const exclusivePreview = billingPreview({
      amountMinor: 10000,
      treatment: "VAT_APPLICABLE",
      rateBps: 2500,
      priceIncludesVat: false,
    });
    assert.equal(exclusive.ok, true);
    if (!exclusive.ok) return;
    assert.equal(exclusive.selected.netMinor, exclusivePreview.totalNetMinor);
    assert.equal(exclusive.selected.vatMinor, exclusivePreview.totalVatMinor);
    assert.equal(exclusive.selected.grossMinor, exclusivePreview.totalGrossMinor);

    const inclusive = simulateVatCalculator(input({ priceIncludesVat: true }));
    const inclusivePreview = billingPreview({
      amountMinor: 10000,
      treatment: "VAT_APPLICABLE",
      rateBps: 2500,
      priceIncludesVat: true,
    });
    assert.equal(inclusive.ok, true);
    if (!inclusive.ok) return;
    assert.equal(inclusive.selected.netMinor, inclusivePreview.totalNetMinor);
    assert.equal(inclusive.selected.vatMinor, inclusivePreview.totalVatMinor);
    assert.equal(inclusive.selected.grossMinor, inclusivePreview.totalGrossMinor);

    const discounted = simulateVatCalculator(
      input({ discountKind: "percent_discount", discountValue: "10" })
    );
    const discountedPreview = billingPreview({
      amountMinor: 10000,
      treatment: "VAT_APPLICABLE",
      rateBps: 2500,
      priceIncludesVat: false,
      override: { kind: "percent_discount", amountMinor: null, percentBps: 1000 },
    });
    assert.equal(discounted.ok, true);
    if (!discounted.ok) return;
    assert.equal(discounted.selected.netMinor, discountedPreview.totalNetMinor);
    assert.equal(discounted.selected.vatMinor, discountedPreview.totalVatMinor);
    assert.equal(discounted.selected.grossMinor, discountedPreview.totalGrossMinor);
  });

  it("keeps English and Croatian calculator copy distinct", () => {
    const en = vatCalculatorMessages("en");
    const hr = vatCalculatorMessages("hr");
    assert.equal(en.title, "VAT Calculator / Preview");
    assert.equal(hr.title, "Kalkulator / pregled PDV-a");
    assert.equal(en.simulationLabel, "SIMULATION ONLY");
    assert.equal(hr.simulationLabel, "SAMO SIMULACIJA");
    assert.notEqual(en.comparisonExplanation, hr.comparisonExplanation);
  });
});

describe("VAT calculator isolation contract", () => {
  it("does not invoke financial writes or depend on write gates", () => {
    const calculator = readFileSync(
      resolve("app/dashboard/payments/_components/VatCalculator.tsx"),
      "utf8"
    );
    const simulation = readFileSync(
      resolve("app/dashboard/payments/_lib/vat-calculator.ts"),
      "utf8"
    );
    const settings = readFileSync(
      resolve("app/dashboard/payments/settings/page.tsx"),
      "utf8"
    );
    for (const source of [calculator, simulation]) {
      assert.doesNotMatch(source, /generate_membership_charges/);
      assert.doesNotMatch(source, /record_membership_payment/);
      assert.doesNotMatch(source, /saveClubVatConfigurationAction/);
      assert.doesNotMatch(source, /saveClubFinancialSettingsAction/);
      assert.doesNotMatch(source, /requirePaymentsWrite/);
      assert.doesNotMatch(source, /MEMBERSHIP_PAYMENTS_WRITES_ENABLED/);
      assert.doesNotMatch(source, /from\("club_vat_configurations"\)/);
    }
    assert.match(calculator, /data-vat-calculator="simulation"/);
    assert.doesNotMatch(calculator, /type="submit"/);
    assert.doesNotMatch(calculator, /Save VAT configuration/);
    assert.match(settings, /<VatCalculator /);
    assert.match(settings, /Confirmed VAT configuration/);
    const vatFormIndex = settings.indexOf("Save VAT configuration");
    const calculatorIndex = settings.indexOf("<VatCalculator");
    assert.equal(vatFormIndex > -1 && calculatorIndex > vatFormIndex, true);
  });
});
