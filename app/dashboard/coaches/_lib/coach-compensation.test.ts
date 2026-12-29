import assert from "node:assert/strict";

import {
  agreementStatus,
  canEndAgreement,
  coachCompensationStatus,
  formatAgreementRates,
  nextScheduledAgreement,
  parseCompensationAgreement,
  scheduledAgreements,
} from "@/app/dashboard/coaches/_lib/coach-compensation";
import { parseDecimalToMinor } from "@/app/dashboard/payments/_lib/money";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const base = {
  coachId: "10000000-0000-4000-8000-000000000003",
  currency: "EUR",
  monthlyAmount: "",
  hourlyRate: "",
  perTrainingRate: "",
  useMonthly: false,
  useHourly: false,
  usePerTraining: false,
  effectiveStart: "2026-12-01",
  effectiveEnd: "",
  adminNote: "",
};

pass("fixed monthly stores exact minor units", () => {
  const parsed = parseCompensationAgreement({
    ...base,
    model: "fixed_monthly",
    monthlyAmount: "500.00",
  });
  assert.equal(parsed.monthlyAmountMinor, 50000);
  assert.equal(parsed.hourlyRateMinor, null);
  assert.equal(parsed.perTrainingRateMinor, null);
  assert.equal(parsed.currency, "EUR");
});

pass("hourly and per-training models store only their rate", () => {
  const hourly = parseCompensationAgreement({
    ...base,
    model: "hourly",
    hourlyRate: "20.50",
  });
  assert.equal(hourly.hourlyRateMinor, 2050);
  assert.equal(hourly.monthlyAmountMinor, null);

  const perTraining = parseCompensationAgreement({
    ...base,
    model: "per_training",
    perTrainingRate: "30",
  });
  assert.equal(perTraining.perTrainingRateMinor, 3000);
});

pass("combined stores two or three explicit components", () => {
  const two = parseCompensationAgreement({
    ...base,
    model: "combined",
    useMonthly: true,
    useHourly: true,
    monthlyAmount: "300",
    hourlyRate: "10",
  });
  assert.equal(two.monthlyAmountMinor, 30000);
  assert.equal(two.hourlyRateMinor, 1000);
  assert.equal(two.perTrainingRateMinor, null);

  const three = parseCompensationAgreement({
    ...base,
    model: "combined",
    useMonthly: true,
    useHourly: true,
    usePerTraining: true,
    monthlyAmount: "250",
    hourlyRate: "10",
    perTrainingRate: "15",
  });
  assert.equal(three.perTrainingRateMinor, 1500);
});

pass("zero amounts extra decimals and invalid currency are rejected", () => {
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "fixed_monthly",
        monthlyAmount: "0",
      }),
    /greater than zero/
  );
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "hourly",
        hourlyRate: "20.555",
      }),
    /decimal places/
  );
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "hourly",
        currency: "euro",
        hourlyRate: "20",
      }),
    /3-letter ISO/
  );
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "combined",
        useMonthly: true,
        monthlyAmount: "100",
      }),
    /at least two/
  );
});

pass("JPY uses zero decimal places without silent rounding", () => {
  assert.equal(parseDecimalToMinor("500", "JPY"), 500);
  const parsed = parseCompensationAgreement({
    ...base,
    model: "fixed_monthly",
    currency: "JPY",
    monthlyAmount: "500",
  });
  assert.equal(parsed.monthlyAmountMinor, 500);
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "fixed_monthly",
        currency: "JPY",
        monthlyAmount: "500.1",
      }),
    /decimal places/
  );
});

pass("missing required fields and invalid date ranges are rejected", () => {
  assert.throws(
    () => parseCompensationAgreement({ ...base, model: "hourly", hourlyRate: "" }),
    /required/
  );
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "fixed_monthly",
        monthlyAmount: "100",
        effectiveStart: "",
      }),
    /start date/
  );
  assert.throws(
    () =>
      parseCompensationAgreement({
        ...base,
        model: "fixed_monthly",
        monthlyAmount: "100",
        effectiveEnd: "2026-11-30",
      }),
    /before the start/
  );
});

pass("status is derived from inclusive dates and voiding", () => {
  assert.equal(
    agreementStatus(
      { effectiveStart: "2026-12-01", effectiveEnd: null, voidedAt: null },
      "2026-12-29"
    ),
    "active"
  );
  assert.equal(
    agreementStatus(
      { effectiveStart: "2027-01-01", effectiveEnd: null, voidedAt: null },
      "2026-12-29"
    ),
    "scheduled"
  );
  assert.equal(
    agreementStatus(
      { effectiveStart: "2026-01-01", effectiveEnd: "2026-12-28", voidedAt: null },
      "2026-12-29"
    ),
    "expired"
  );
  assert.equal(
    agreementStatus(
      {
        effectiveStart: "2027-01-01",
        effectiveEnd: null,
        voidedAt: "2026-12-20T00:00:00Z",
      },
      "2026-12-29"
    ),
    "voided"
  );
  assert.equal(coachCompensationStatus([], "2026-12-29"), "not_configured");
  assert.equal(
    coachCompensationStatus(
      [{ effectiveStart: "2026-12-01", effectiveEnd: null, voidedAt: null }],
      "2026-12-29"
    ),
    "active"
  );
});

pass("next scheduled agreement is the earliest future start", () => {
  const next = nextScheduledAgreement([
    { status: "scheduled", effectiveStart: "2027-02-01" },
    { status: "active", effectiveStart: "2026-12-01" },
    { status: "scheduled", effectiveStart: "2027-01-15" },
  ]);
  assert.equal(next?.effectiveStart, "2027-01-15");
  assert.deepEqual(
    scheduledAgreements([
      { status: "scheduled", effectiveStart: "2027-02-01" },
      { status: "scheduled", effectiveStart: "2027-01-15" },
    ]).map((agreement) => agreement.effectiveStart),
    ["2027-01-15", "2027-02-01"]
  );
});

pass("end action is offered only for an open active agreement", () => {
  assert.equal(
    canEndAgreement({ status: "active", effectiveEnd: null }),
    true
  );
  assert.equal(
    canEndAgreement({ status: "active", effectiveEnd: "2027-01-14" }),
    false
  );
});

pass("unsafe minor units do not crash rate display", () => {
  assert.equal(
    formatAgreementRates({
      model: "hourly",
      currency: "EUR",
      monthlyAmountMinor: null,
      hourlyRateMinor: Number.MAX_SAFE_INTEGER + 1,
      perTrainingRateMinor: null,
    }),
    "— / hour"
  );
});

pass("rate display uses minor-unit decimal strings", () => {
  assert.equal(
    formatAgreementRates({
      model: "combined",
      currency: "EUR",
      monthlyAmountMinor: 30000,
      hourlyRateMinor: 1000,
      perTrainingRateMinor: null,
    }),
    "300.00 EUR / month + 10.00 EUR / hour"
  );
});
