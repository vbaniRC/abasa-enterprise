/**
 * Payment provider abstraction. Membership Payments 1.0 records payments
 * manually. Stripe identifiers are optional and Stripe is not activated.
 */

export const PAYMENT_METHODS = [
  "bank_transfer",
  "cash",
  "card_manual",
  "other",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type PaymentProviderId = "manual" | "stripe";

export type ProviderPaymentIntent = {
  provider: PaymentProviderId;
  clubId: string;
  chargeIds: string[];
  amountMinor: number;
  currency: string;
  stripeCheckoutSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  stripeConnectedAccountId?: string | null;
};

export type ProviderPaymentStatus =
  | "not_started"
  | "pending"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface PaymentProvider {
  id: PaymentProviderId;
  initiate(intent: ProviderPaymentIntent): Promise<{
    status: ProviderPaymentStatus;
    redirectUrl: string | null;
  }>;
}

export const manualPaymentProvider: PaymentProvider = {
  id: "manual",
  async initiate() {
    return { status: "not_started", redirectUrl: null };
  },
};

export const stripePaymentProviderDisabled: PaymentProvider = {
  id: "stripe",
  async initiate() {
    throw new Error(
      "Stripe payments are not activated in Membership Payments 1.0."
    );
  },
};

export function getPaymentProvider(
  provider: PaymentProviderId = "manual"
): PaymentProvider {
  if (provider === "stripe") {
    return stripePaymentProviderDisabled;
  }
  return manualPaymentProvider;
}

export type StripeClubMapping = {
  clubId: string;
  stripeConnectedAccountId: string | null;
  merchantOfRecord: "club" | "unspecified";
  chargesEnabled: boolean;
};

export function emptyStripeClubMapping(clubId: string): StripeClubMapping {
  return {
    clubId,
    stripeConnectedAccountId: null,
    merchantOfRecord: "unspecified",
    chargesEnabled: false,
  };
}
