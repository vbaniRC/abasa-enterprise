import { applyDeliveryEventStatus } from "@/lib/communications/status";
import type { CommunicationsProvider } from "@/lib/communications/provider";
import type { CommunicationStatus } from "@/lib/communications/types";

export type StoredDeliveryMessage = {
  id: string;
  clubId: string;
  status: CommunicationStatus;
  providerMessageId: string | null;
  recipientEmail: string | null;
};

export type WebhookProcessResult =
  | { ok: true; duplicate?: boolean; ignored?: boolean; status?: CommunicationStatus }
  | { ok: false; code: string; httpStatus: number };

export async function processResendWebhook(input: {
  provider: CommunicationsProvider;
  payload: string;
  headers: Record<string, string | undefined>;
  secret: string | null;
  findMessageByProviderId: (
    providerMessageId: string
  ) => Promise<StoredDeliveryMessage | null>;
  hasEvent: (providerEventId: string) => Promise<boolean>;
  storeUnmatched?: (event: {
    providerMessageId: string;
    providerEventId: string;
    eventType: string;
    occurredAt: string | null;
  }) => Promise<void>;
  recordEvent: (event: {
    messageId: string;
    clubId: string;
    providerEventId: string;
    eventType: string;
    occurredAt: string | null;
  }) => Promise<void>;
  updateStatus: (messageId: string, status: CommunicationStatus) => Promise<void>;
  suppress: (input: {
    clubId: string;
    email: string;
    reason: "bounce" | "complaint";
    messageId: string;
  }) => Promise<void>;
}): Promise<WebhookProcessResult> {
  const verified = input.provider.verifyWebhookSignature({
    payload: input.payload,
    headers: input.headers,
    secret: input.secret,
  });
  if (!verified.ok) {
    return { ok: false, code: "code" in verified ? verified.code : "invalid_signature", httpStatus: 401 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.payload);
  } catch {
    return { ok: false, code: "invalid", httpStatus: 400 };
  }

  const eventId =
    input.headers["svix-id"] ??
    input.headers["Svix-Id"] ??
    null;
  let event;
  try {
    event = input.provider.normalizeDeliveryEvent(parsed, eventId);
  } catch {
    return { ok: false, code: "invalid", httpStatus: 400 };
  }

  if (await input.hasEvent(event.providerEventId)) {
    return { ok: true, duplicate: true };
  }

  if (!event.providerMessageId) {
    return { ok: false, code: "unknown_message", httpStatus: 202 };
  }

  const message = await input.findMessageByProviderId(event.providerMessageId);
  if (!message) {
    if (input.storeUnmatched) {
      await input.storeUnmatched({
        providerMessageId: event.providerMessageId,
        providerEventId: event.providerEventId,
        eventType: event.eventType,
        occurredAt: event.occurredAt,
      });
      return { ok: true, ignored: true };
    }
    return { ok: false, code: "unknown_message", httpStatus: 503 };
  }

  await input.recordEvent({
    messageId: message.id,
    clubId: message.clubId,
    providerEventId: event.providerEventId,
    eventType: event.eventType,
    occurredAt: event.occurredAt,
  });

  if (event.eventType === "ignored" || event.eventType === "delayed") {
    return { ok: true, ignored: event.eventType === "ignored", status: message.status };
  }

  const next = applyDeliveryEventStatus(message.status, event.eventType);
  if (next !== message.status) {
    await input.updateStatus(message.id, next);
  }

  if (
    (event.eventType === "bounced" || event.eventType === "complained") &&
    message.recipientEmail
  ) {
    await input.suppress({
      clubId: message.clubId,
      email: message.recipientEmail,
      reason: event.eventType === "bounced" ? "bounce" : "complaint",
      messageId: message.id,
    });
  }

  return { ok: true, status: next };
}
