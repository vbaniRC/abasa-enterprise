/**
 * Stable server-side contracts for ABASA Web, future Mobile, and Parents Portal.
 * Clients must not recalculate pricing or VAT.
 */

export type MembershipFeeContract = {
  memberId: number;
  status: "priced" | "exempt" | "review";
  amountMinor: number | null;
  currency: string | null;
  frequency: string | null;
  source: string;
  explanation: string;
};

export type ChargeContract = {
  chargeId: string;
  memberId: number | null;
  memberName: string;
  billingPeriodKey: string;
  currency: string;
  netAmountMinor: number;
  vatAmountMinor: number;
  grossAmountMinor: number;
  allocatedMinor: number;
  outstandingMinor: number;
  status: string;
  vatTreatment: string;
};

export type OutstandingBalanceContract = {
  memberId: number;
  currency: string;
  outstandingMinor: number;
  overdueMinor: number;
};

export type PaymentHistoryContract = {
  paymentId: string;
  memberId: number | null;
  amountMinor: number;
  currency: string;
  method: string;
  paidOn: string;
  unallocatedMinor: number;
};

export type PaymentInitiationContract = {
  provider: "manual" | "stripe";
  accepted: boolean;
  message: string;
};

export type PaymentStatusContract = {
  paymentId: string;
  status: "recorded" | "reversed" | "refunded";
};

export const MOBILE_CAPABILITIES = [
  "membership_fee_retrieval",
  "charge_retrieval",
  "outstanding_balance",
  "payment_history",
  "payment_initiation",
  "payment_status",
] as const;
