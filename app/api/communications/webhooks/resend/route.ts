import { NextResponse } from "next/server";

import { getCommunicationsProvider } from "@/lib/communications/resend-adapter";
import { processResendWebhook } from "@/lib/communications/webhook";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return null;
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function POST(request: Request) {
  const payload = await request.text();
  const headers: Record<string, string | undefined> = {
    "svix-id": request.headers.get("svix-id") ?? undefined,
    "svix-timestamp": request.headers.get("svix-timestamp") ?? undefined,
    "svix-signature": request.headers.get("svix-signature") ?? undefined,
  };

  const client = adminClient();
  let result;
  try {
    result = await processResendWebhook({
    provider: getCommunicationsProvider(),
    payload,
    headers,
    secret: process.env.RESEND_WEBHOOK_SECRET ?? null,
    async findMessageByProviderId(providerMessageId) {
      if (!client) return null;
      const { data } = await client
        .from("communication_messages")
        .select("id, club_id, status, provider_message_id, recipient_email")
        .eq("provider", "resend")
        .eq("provider_message_id", providerMessageId)
        .maybeSingle();
      if (!data) return null;
      return {
        id: String(data.id),
        clubId: String(data.club_id),
        status: data.status,
        providerMessageId: data.provider_message_id,
        recipientEmail: data.recipient_email,
      };
    },
    async hasEvent(providerEventId) {
      if (!client) return false;
      const recorded = await client
        .from("communication_delivery_events")
        .select("id")
        .eq("provider", "resend")
        .eq("provider_event_id", providerEventId)
        .maybeSingle();
      if (recorded.data) return true;
      const unmatched = await client
        .from("communication_unmatched_provider_events")
        .select("id")
        .eq("provider", "resend")
        .eq("provider_event_id", providerEventId)
        .maybeSingle();
      return Boolean(unmatched.data);
    },
    async storeUnmatched(event) {
      if (!client) {
        throw new Error("webhook store unavailable");
      }
      const recorded = await client.rpc("record_communication_provider_event", {
        p_provider_message_id: event.providerMessageId,
        p_provider_event_id: event.providerEventId,
        p_event_type: event.eventType,
        p_occurred_at: event.occurredAt,
      });
      if (recorded.error) {
        throw new Error("webhook store failed");
      }
      const result = (recorded.data ?? {}) as Record<string, unknown>;
      if (result.ok !== true && result.code !== "duplicate_event") {
        throw new Error("webhook store failed");
      }
    },
    async recordEvent(event) {
      if (!client) {
        throw new Error("webhook store unavailable");
      }
      const { data } = await client
        .from("communication_messages")
        .select("provider_message_id")
        .eq("id", event.messageId)
        .eq("club_id", event.clubId)
        .maybeSingle();
      if (!data?.provider_message_id) {
        throw new Error("webhook message missing provider id");
      }
      const recorded = await client.rpc("record_communication_provider_event", {
        p_provider_message_id: data.provider_message_id,
        p_provider_event_id: event.providerEventId,
        p_event_type: event.eventType,
        p_occurred_at: event.occurredAt,
      });
      if (recorded.error) {
        throw new Error("webhook store failed");
      }
      const result = (recorded.data ?? {}) as Record<string, unknown>;
      if (result.ok !== true && result.code !== "duplicate_event") {
        throw new Error("webhook store failed");
      }
    },
    async updateStatus() {
      // Status changes are applied by record_communication_provider_event.
    },
    async suppress() {
      // Suppressions are applied by record_communication_provider_event.
    },
    });
  } catch {
    return NextResponse.json({ ok: false, code: "store_failed" }, { status: 500 });
  }

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: "code" in result ? result.code : "invalid" },
      { status: "httpStatus" in result ? result.httpStatus : 400 }
    );
  }
  return NextResponse.json({
    ok: true,
    duplicate: "duplicate" in result && result.duplicate === true,
  });
}
