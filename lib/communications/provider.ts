import type {
  NormalizedDeliveryEvent,
  NormalizedProviderError,
  OutboundEmailMessage,
  ProviderSendResult,
  WebhookVerificationInput,
  WebhookVerificationResult,
} from "@/lib/communications/types";

export type CommunicationsProvider = {
  readonly name: "resend";
  sendSingle(message: OutboundEmailMessage): Promise<ProviderSendResult>;
  sendBatch(messages: OutboundEmailMessage[]): Promise<ProviderSendResult[]>;
  normalizeError(error: unknown): NormalizedProviderError;
  normalizeDeliveryEvent(
    payload: unknown,
    eventId?: string | null
  ): NormalizedDeliveryEvent;
  verifyWebhookSignature(
    input: WebhookVerificationInput
  ): WebhookVerificationResult;
};
