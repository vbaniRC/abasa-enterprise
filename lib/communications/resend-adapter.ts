import { createHmac, timingSafeEqual } from "node:crypto";

import {
  CommunicationsProviderDisabledError,
  normalizeCommunicationsProviderError,
} from "@/lib/communications/errors";
import type { CommunicationsProvider } from "@/lib/communications/provider";
import type {
  CommunicationStatus,
  NormalizedDeliveryEvent,
  OutboundEmailMessage,
  ProviderSendResult,
  WebhookVerificationInput,
  WebhookVerificationResult,
} from "@/lib/communications/types";

const EVENT_MAP: Record<string, CommunicationStatus | "ignored"> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
  "email.delivery_delayed": "ignored",
};

function header(
  headers: Record<string, string | undefined>,
  name: string
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (direct) return direct;
  const match = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === name.toLowerCase()
  );
  return match?.[1];
}

function decodeSecret(secret: string): Buffer {
  const trimmed = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  try {
    return Buffer.from(trimmed, "base64");
  } catch {
    return Buffer.from(trimmed, "utf8");
  }
}

export function verifyResendWebhookSignature(
  input: WebhookVerificationInput
): WebhookVerificationResult {
  if (!input.secret) {
    return { ok: false, code: "missing_secret" };
  }

  const id = header(input.headers, "svix-id");
  const timestamp = header(input.headers, "svix-timestamp");
  const signatureHeader = header(input.headers, "svix-signature");

  if (!id || !timestamp || !signatureHeader) {
    return { ok: false, code: "missing_headers" };
  }

  const timestampMs = Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) {
    return { ok: false, code: "stale_timestamp" };
  }

  const signed = `${id}.${timestamp}.${input.payload}`;
  const expected = createHmac("sha256", decodeSecret(input.secret))
    .update(signed)
    .digest("base64");

  const candidates = signatureHeader
    .split(" ")
    .map((part) => part.replace(/^v1,/, "").trim())
    .filter(Boolean);

  const expectedBuffer = Buffer.from(expected);
  const matched = candidates.some((candidate) => {
    const actual = Buffer.from(candidate);
    return (
      actual.length === expectedBuffer.length &&
      timingSafeEqual(actual, expectedBuffer)
    );
  });

  return matched ? { ok: true } : { ok: false, code: "invalid_signature" };
}

export function normalizeResendDeliveryEvent(
  payload: unknown,
  eventId?: string | null
): NormalizedDeliveryEvent {
  const body =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const data =
    body.data && typeof body.data === "object"
      ? (body.data as Record<string, unknown>)
      : {};
  const type = typeof body.type === "string" ? body.type : "";
  const resolvedEventId =
    (typeof eventId === "string" && eventId.trim()) ||
    (typeof body.id === "string" && body.id.trim()) ||
    "";

  if (!resolvedEventId) {
    throw new Error("invalid missing webhook event id");
  }

  return {
    provider: "resend",
    providerEventId: resolvedEventId,
    providerMessageId:
      typeof data.email_id === "string"
        ? data.email_id
        : typeof data.id === "string"
          ? data.id
          : null,
    eventType: EVENT_MAP[type] ?? "ignored",
    occurredAt: typeof body.created_at === "string" ? body.created_at : null,
  };
}

async function refuseSend(
  _message: OutboundEmailMessage
): Promise<ProviderSendResult> {
  throw new CommunicationsProviderDisabledError();
}

export function createResendCommunicationsAdapter(): CommunicationsProvider {
  return {
    name: "resend",
    sendSingle: refuseSend,
    async sendBatch(messages) {
      if (messages.length === 0) {
        return [];
      }
      throw new CommunicationsProviderDisabledError();
    },
    normalizeError: normalizeCommunicationsProviderError,
    normalizeDeliveryEvent: normalizeResendDeliveryEvent,
    verifyWebhookSignature: verifyResendWebhookSignature,
  };
}

export function getCommunicationsProvider(): CommunicationsProvider {
  return createResendCommunicationsAdapter();
}
