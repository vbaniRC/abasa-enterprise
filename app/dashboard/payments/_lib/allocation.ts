import { addMinor, subtractMinor } from "@/app/dashboard/payments/_lib/money";
import {
  deriveChargeStatus,
  type ChargeStatus,
} from "@/app/dashboard/payments/_lib/status";

export type OpenChargeBalance = {
  chargeId: string;
  currency: string;
  grossAmountMinor: number;
  allocatedMinor: number;
  status: ChargeStatus;
  dueOn: string;
};

export type AllocationRequest = {
  chargeId: string;
  amountMinor: number;
};

export type AllocationResult = {
  allocations: AllocationRequest[];
  unallocatedMinor: number;
  creditMinor: number;
  updatedCharges: Array<{
    chargeId: string;
    allocatedMinor: number;
    outstandingMinor: number;
    status: ChargeStatus;
  }>;
};

export function outstandingMinor(charge: OpenChargeBalance): number {
  return Math.max(0, subtractMinor(charge.grossAmountMinor, charge.allocatedMinor));
}

export function allocatePayment(input: {
  paymentAmountMinor: number;
  paymentCurrency: string;
  alreadyAllocatedMinor: number;
  charges: readonly OpenChargeBalance[];
  requests: readonly AllocationRequest[];
  today: string;
}): AllocationResult {
  if (input.paymentAmountMinor <= 0) {
    throw new Error("Payment amount must be greater than zero.");
  }

  const available = subtractMinor(
    input.paymentAmountMinor,
    input.alreadyAllocatedMinor
  );
  if (available < 0) {
    throw new Error("Existing allocations already exceed the payment amount.");
  }

  const chargeMap = new Map(input.charges.map((charge) => [charge.chargeId, charge]));
  let remaining = available;
  const allocations: AllocationRequest[] = [];

  for (const request of input.requests) {
    if (request.amountMinor <= 0) {
      throw new Error("Allocation amount must be greater than zero.");
    }
    const charge = chargeMap.get(request.chargeId);
    if (!charge) {
      throw new Error("Allocation target charge was not found.");
    }
    if (charge.currency !== input.paymentCurrency) {
      throw new Error("Payment and charge currencies must match.");
    }
    if (charge.status === "CANCELLED" || charge.status === "DRAFT") {
      throw new Error("Payments can be allocated only to finalized open charges.");
    }
    const outstanding = outstandingMinor(charge);
    if (request.amountMinor > outstanding) {
      throw new Error("Allocation exceeds the charge outstanding balance.");
    }
    if (request.amountMinor > remaining) {
      throw new Error("Allocation exceeds the available payment balance.");
    }
    remaining = subtractMinor(remaining, request.amountMinor);
    allocations.push(request);
    chargeMap.set(request.chargeId, {
      ...charge,
      allocatedMinor: addMinor(charge.allocatedMinor, request.amountMinor),
    });
  }

  const updatedCharges = input.charges.map((original) => {
    const current = chargeMap.get(original.chargeId) ?? original;
    const status = deriveChargeStatus({
      current: original.status === "DRAFT" ? "OPEN" : original.status,
      grossAmountMinor: current.grossAmountMinor,
      allocatedMinor: current.allocatedMinor,
      dueOn: current.dueOn,
      today: input.today,
    });
    return {
      chargeId: current.chargeId,
      allocatedMinor: current.allocatedMinor,
      outstandingMinor: outstandingMinor(current),
      status,
    };
  });

  return {
    allocations,
    unallocatedMinor: remaining,
    creditMinor: remaining,
    updatedCharges,
  };
}
