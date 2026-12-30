import { createHmac, timingSafeEqual } from "node:crypto";

import {
  CommunicationsProviderDisabledError,
  CommunicationsProviderNotConfiguredError,
  CommunicationsProviderTimeoutError,
  CommunicationsProviderUnknownOutcomeError,
  normalizeCommunicationsProviderError,
} from "@/lib/communications/errors";
import type { CommunicationsProvider } from "@/lib/communications/provider";
import {
  isCommunicationsSendingEnabled,
  isE4DControlledActivationEnabled,
} from "@/lib/communications/sending-gate";
import {
  isValidEmail,
  resolveSenderIdentity,
} from "@/lib/communications/sender-identity";
import type {
  CommunicationStatus,
  NormalizedDeliveryEvent,
  OutboundEmailMessage,
  ProviderSendResult,
  WebhookVerificationInput,
  WebhookVerificationResult,
} from "@/lib/communications/types";

const EVENT_MAP: Record<string, CommunicationStatus | "delayed" | "ignored"> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
  "email.delivery_delayed": "delayed",
};

const RESEND_API = "https://api.resend.com";

export type ResendAdapterOptions = {
  sendingEnabled?: boolean;
  apiKey?: string | null;
  verifiedDomain?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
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

function assertSafeMessage(
  message: OutboundEmailMessage,
  verifiedDomain: string | null | undefined
) {
  const identity = resolveSenderIdentity({
    displayName: message.fromDisplayName,
    fromAddress: message.fromAddress,
    verifiedDomain,
    replyMode: message.replyTo ? "reply_enabled" : "no_reply",
    replyToEmail: message.replyTo,
    replyToConfirmed: Boolean(message.replyTo),
  });
  if (!identity.ok) {
    throw new Error(`invalid sender ${"code" in identity ? identity.code : "invalid"}`);
  }
  if (!isValidEmail(message.to) || /[\r\n]/.test(message.subject)) {
    throw new Error("invalid recipient or subject");
  }
  if (!message.idempotencyKey.trim()) {
    throw new Error("invalid missing idempotency key");
  }
}

async function postResend(
  path: string,
  body: unknown,
  options: Required<Pick<ResendAdapterOptions, "apiKey" | "fetchImpl" | "timeoutMs">> & {
    idempotencyKey: string;
  }
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const response = await options.fetchImpl(`${RESEND_API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": options.idempotencyKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (response.status === 429) {
      throw new Error("rate limited");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("unauthorized");
    }
    if (response.status >= 500) {
      throw new Error("unavailable");
    }
    if (!response.ok) {
      throw new Error("invalid provider request");
    }
    return parsed;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new CommunicationsProviderTimeoutError();
    }
    if (
      error instanceof Error &&
      (error.message.includes("rate") ||
        error.message.includes("unauthorized") ||
        error.message.includes("unavailable") ||
        error.message.includes("invalid"))
    ) {
      throw error;
    }
    throw new CommunicationsProviderUnknownOutcomeError();
  } finally {
    clearTimeout(timer);
  }
}

function toPayload(message: OutboundEmailMessage) {
  return {
    from: `${message.fromDisplayName} <${message.fromAddress}>`,
    to: [message.to],
    subject: message.subject,
    html: message.html,
    text: message.text ?? "",
    reply_to: message.replyTo || undefined,
    attachments: message.attachments?.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.contentBase64,
      content_type: attachment.contentType,
    })),
  };
}

function readProviderId(payload: unknown): string {
  if (payload && typeof payload === "object") {
    const id = (payload as Record<string, unknown>).id;
    if (typeof id === "string" && id.trim()) {
      return id;
    }
  }
  throw new CommunicationsProviderUnknownOutcomeError();
}

export function createResendCommunicationsAdapter(
  options: ResendAdapterOptions = {}
): CommunicationsProvider {
  const sendingEnabled =
    options.sendingEnabled === true && typeof options.fetchImpl === "function"
      ? true
      : isCommunicationsSendingEnabled(options.sendingEnabled);
  const apiKey = options.apiKey ?? process.env.COMMUNICATIONS_RESEND_API_KEY ?? null;
  const verifiedDomain = options.verifiedDomain ?? null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;

  async function refuseOrSend(
    messages: OutboundEmailMessage[],
    batch: boolean
  ): Promise<ProviderSendResult[]> {
    if (!sendingEnabled) {
      throw new CommunicationsProviderDisabledError();
    }
    if (!apiKey) {
      throw new CommunicationsProviderNotConfiguredError();
    }
    for (const message of messages) {
      assertSafeMessage(message, verifiedDomain);
    }
    if (messages.length === 0) {
      return [];
    }

    if (!batch || messages.length === 1) {
      const results: ProviderSendResult[] = [];
      for (const message of messages) {
        const payload = await postResend("/emails", toPayload(message), {
          apiKey,
          fetchImpl,
          timeoutMs,
          idempotencyKey: message.idempotencyKey,
        });
        results.push({
          provider: "resend",
          providerMessageId: readProviderId(payload),
          accepted: true,
        });
      }
      return results;
    }

    const payload = await postResend(
      "/emails/batch",
      messages.map(toPayload),
      {
        apiKey,
        fetchImpl,
        timeoutMs,
        idempotencyKey: messages.map((message) => message.idempotencyKey).join(":"),
      }
    );
    const rows = Array.isArray(payload)
      ? payload
      : payload &&
          typeof payload === "object" &&
          Array.isArray((payload as { data?: unknown }).data)
        ? ((payload as { data: unknown[] }).data)
        : null;
    if (!rows || rows.length !== messages.length) {
      throw new CommunicationsProviderUnknownOutcomeError();
    }
    return rows.map((row) => ({
      provider: "resend" as const,
      providerMessageId: readProviderId(row),
      accepted: true as const,
    }));
  }

  return {
    name: "resend",
    async sendSingle(message) {
      const [result] = await refuseOrSend([message], false);
      return result;
    },
    sendBatch(messages) {
      return refuseOrSend(messages, true);
    },
    normalizeError: normalizeCommunicationsProviderError,
    normalizeDeliveryEvent: normalizeResendDeliveryEvent,
    verifyWebhookSignature: verifyResendWebhookSignature,
  };
}

export function getCommunicationsProvider(
  options: ResendAdapterOptions = {}
): CommunicationsProvider {
  return createResendCommunicationsAdapter(options);
}

export function getE4DCommunicationsProvider(
  options: ResendAdapterOptions = {}
): CommunicationsProvider {
  const enabled = isE4DControlledActivationEnabled(options.sendingEnabled);
  return createResendCommunicationsAdapter({
    ...options,
    sendingEnabled: enabled,
    fetchImpl: enabled ? (options.fetchImpl ?? fetch) : undefined,
  });
}
