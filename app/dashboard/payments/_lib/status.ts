export const CHARGE_STATUSES = [
  "DRAFT",
  "OPEN",
  "PARTIALLY_PAID",
  "PAID",
  "OVERDUE",
  "CANCELLED",
] as const;

export type ChargeStatus = (typeof CHARGE_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<ChargeStatus, readonly ChargeStatus[]> = {
  DRAFT: ["OPEN", "CANCELLED"],
  OPEN: ["PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED"],
  PARTIALLY_PAID: ["PAID", "OVERDUE", "CANCELLED"],
  PAID: [],
  OVERDUE: ["PARTIALLY_PAID", "PAID", "CANCELLED"],
  CANCELLED: [],
};

export function isChargeStatus(value: string): value is ChargeStatus {
  return (CHARGE_STATUSES as readonly string[]).includes(value);
}

export function canTransitionChargeStatus(
  from: ChargeStatus,
  to: ChargeStatus
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function deriveChargeStatus(input: {
  current: ChargeStatus;
  grossAmountMinor: number;
  allocatedMinor: number;
  dueOn: string;
  today: string;
}): ChargeStatus {
  if (input.current === "CANCELLED" || input.current === "DRAFT") {
    return input.current;
  }

  if (input.allocatedMinor < 0) {
    throw new Error("Allocated amount cannot be negative.");
  }
  if (input.allocatedMinor > input.grossAmountMinor) {
    throw new Error("Allocated amount cannot exceed the charge gross amount.");
  }

  if (input.allocatedMinor === 0) {
    return input.today > input.dueOn ? "OVERDUE" : "OPEN";
  }
  if (input.allocatedMinor < input.grossAmountMinor) {
    return input.today > input.dueOn ? "OVERDUE" : "PARTIALLY_PAID";
  }
  return "PAID";
}

export function assertChargeStatusTransition(
  from: ChargeStatus,
  to: ChargeStatus
): void {
  if (from === to) return;
  if (!canTransitionChargeStatus(from, to)) {
    throw new Error(`Charge status cannot change from ${from} to ${to}.`);
  }
}
