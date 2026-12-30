export const COMMUNICATION_CATEGORIES = [
  "operational",
  "financial",
  "marketing",
] as const;

export type CommunicationCategory = (typeof COMMUNICATION_CATEGORIES)[number];

export const COMMUNICATION_STATUSES = [
  "draft",
  "queued",
  "sending",
  "sent",
  "delivered",
  "bounced",
  "failed",
  "complained",
  "cancelled",
] as const;

export type CommunicationStatus = (typeof COMMUNICATION_STATUSES)[number];

export type CommunicationProviderName = "resend";

export type OutboundEmailAttachment = {
  filename: string;
  contentType: string;
  contentBase64: string;
};

export type OutboundEmailMessage = {
  idempotencyKey: string;
  fromDisplayName: string;
  fromAddress: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text?: string;
  attachments?: OutboundEmailAttachment[];
};

export type ProviderSendResult = {
  provider: CommunicationProviderName;
  providerMessageId: string;
  accepted: true;
};

export type ProviderErrorCode =
  | "not_configured"
  | "disabled"
  | "invalid_request"
  | "unauthorized"
  | "rate_limited"
  | "unavailable"
  | "timeout"
  | "unknown_outcome"
  | "unknown";

export type NormalizedProviderError = {
  provider: CommunicationProviderName;
  code: ProviderErrorCode;
  retryable: boolean;
  ambiguous: boolean;
  message: string;
};

export type NormalizedDeliveryEvent = {
  provider: CommunicationProviderName;
  providerEventId: string;
  providerMessageId: string | null;
  eventType: CommunicationStatus | "delayed" | "ignored";
  occurredAt: string | null;
};

export type WebhookVerificationInput = {
  payload: string;
  headers: Record<string, string | undefined>;
  secret: string | null;
};

export type WebhookVerificationResult =
  | { ok: true }
  | { ok: false; code: "missing_secret" | "missing_headers" | "invalid_signature" | "stale_timestamp" };
