import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { allocatePayment } from "./allocation";

describe("membership payments allocation", () => {
  const charges = [
    {
      chargeId: "c1",
      currency: "EUR",
      grossAmountMinor: 9000,
      allocatedMinor: 0,
      status: "OPEN" as const,
      dueOn: "2026-12-15",
    },
    {
      chargeId: "c2",
      currency: "EUR",
      grossAmountMinor: 4000,
      allocatedMinor: 0,
      status: "OPEN" as const,
      dueOn: "2026-12-15",
    },
  ];

  it("records a full payment", () => {
    const result = allocatePayment({
      paymentAmountMinor: 9000,
      paymentCurrency: "EUR",
      alreadyAllocatedMinor: 0,
      charges,
      requests: [{ chargeId: "c1", amountMinor: 9000 }],
      today: "2026-12-10",
    });
    assert.equal(result.updatedCharges[0]?.status, "PAID");
    assert.equal(result.unallocatedMinor, 0);
  });

  it("records a partial payment and multiple allocations", () => {
    const partial = allocatePayment({
      paymentAmountMinor: 3000,
      paymentCurrency: "EUR",
      alreadyAllocatedMinor: 0,
      charges,
      requests: [{ chargeId: "c1", amountMinor: 3000 }],
      today: "2026-12-10",
    });
    assert.equal(partial.updatedCharges[0]?.status, "PARTIALLY_PAID");

    const split = allocatePayment({
      paymentAmountMinor: 13000,
      paymentCurrency: "EUR",
      alreadyAllocatedMinor: 0,
      charges,
      requests: [
        { chargeId: "c1", amountMinor: 9000 },
        { chargeId: "c2", amountMinor: 4000 },
      ],
      today: "2026-12-10",
    });
    assert.equal(split.updatedCharges[1]?.status, "PAID");
  });

  it("keeps overpayments as unallocated credit", () => {
    const result = allocatePayment({
      paymentAmountMinor: 10000,
      paymentCurrency: "EUR",
      alreadyAllocatedMinor: 0,
      charges,
      requests: [{ chargeId: "c1", amountMinor: 9000 }],
      today: "2026-12-10",
    });
    assert.equal(result.creditMinor, 1000);
  });

  it("rejects allocations above available balances", () => {
    assert.throws(() =>
      allocatePayment({
        paymentAmountMinor: 2000,
        paymentCurrency: "EUR",
        alreadyAllocatedMinor: 0,
        charges,
        requests: [{ chargeId: "c1", amountMinor: 3000 }],
        today: "2026-12-10",
      })
    );
  });
});
