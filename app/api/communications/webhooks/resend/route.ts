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
  const result = await processResendWebhook({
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
      const { data } = await client
        .from("communication_delivery_events")
        .select("id")
        .eq("provider", "resend")
        .eq("provider_event_id", providerEventId)
        .maybeSingle();
      return Boolean(data);
    },
    async recordEvent(event) {
      if (!client) return;
      const { data } = await client
        .from("communication_messages")
        .select("provider_message_id")
        .eq("id", event.messageId)
        .eq("club_id", event.clubId)
        .maybeSingle();
      if (!data?.provider_message_id) return;
      await client.rpc("record_communication_provider_event", {
        p_provider_message_id: data.provider_message_id,
        p_provider_event_id: event.providerEventId,
        p_event_type: event.eventType,
        p_occurred_at: event.occurredAt,
      });
    },
    async updateStatus() {
      // Status changes are applied by record_communication_provider_event.
    },
    async suppress() {
      // Suppressions are applied by record_communication_provider_event.
    },
  });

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
