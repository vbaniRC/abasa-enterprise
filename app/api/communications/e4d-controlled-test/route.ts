import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

import {
  processE4DControlledTest,
  type E4DJobSnapshot,
  type E4DRecipientSelection,
} from "@/lib/communications/e4d-controlled-test";
import { getE4DCommunicationsProvider } from "@/lib/communications/resend-adapter";
import { isE4DControlledActivationEnabled } from "@/lib/communications/sending-gate";

export const dynamic = "force-dynamic";

function authorized(request: Request) {
  const secret = process.env.COMMUNICATIONS_WORKER_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  return header === `Bearer ${secret}`;
}

function asSnapshot(payload: Record<string, unknown>): E4DJobSnapshot {
  return {
    jobId: String(payload.job_id ?? ""),
    clubId: String(payload.club_id ?? ""),
    status: String(payload.status ?? ""),
    attemptCount: Number(payload.attempt_count ?? 0),
    recipientEmail: payload.recipient_email ? String(payload.recipient_email) : null,
    sourceKind: payload.source_kind ? String(payload.source_kind) : null,
    coachId: payload.coach_id ? String(payload.coach_id) : null,
    subject: payload.subject ? String(payload.subject) : null,
    text: payload.text ? String(payload.text) : null,
    html: payload.html ? String(payload.html) : null,
    fromDisplayName: payload.from_display_name
      ? String(payload.from_display_name)
      : null,
    fromAddress: payload.from_address ? String(payload.from_address) : null,
    replyTo: payload.reply_to_email ? String(payload.reply_to_email) : null,
    category: payload.category ? String(payload.category) : null,
    replyMode: payload.reply_mode ? String(payload.reply_mode) : null,
    brandingEnabled:
      payload.branding_enabled === true
        ? true
        : payload.branding_enabled === false
          ? false
          : null,
    selection:
      payload.recipient_selection && typeof payload.recipient_selection === "object"
        ? (payload.recipient_selection as E4DRecipientSelection)
        : null,
    attachmentCount: Number(payload.attachment_count ?? 0),
    eligibleRecipientCount: Number(payload.eligible_recipient_count ?? 0),
    activeJobCount: Number(payload.active_job_count ?? 0),
    providerMessageId: payload.provider_message_id
      ? String(payload.provider_message_id)
      : null,
  };
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, code: "forbidden" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
  }

  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const controls = await client
    .from("communication_platform_controls")
    .select("sending_enabled, from_address, verified_sending_domain")
    .eq("id", true)
    .maybeSingle();

  const sendingEnabled = isE4DControlledActivationEnabled(
    controls.data?.sending_enabled === true
  );
  if (!sendingEnabled) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      code: "sending_disabled",
    });
  }

  const provider = getE4DCommunicationsProvider({
    sendingEnabled: controls.data?.sending_enabled === true,
    verifiedDomain: controls.data?.verified_sending_domain ?? null,
  });

  try {
    const result = await processE4DControlledTest({
      provider,
      workerId: "e4d-controlled-test",
      sendingEnabled,
      store: {
        async readControls() {
          return {
            sendingEnabled: controls.data?.sending_enabled === true,
            fromAddress: controls.data?.from_address ?? null,
            verifiedDomain: controls.data?.verified_sending_domain ?? null,
          };
        },
        async claimAuthorisedJob(workerId) {
          const claimed = await client.rpc("claim_communication_e4d_test_job", {
            p_worker_id: workerId,
          });
          if (claimed.error) {
            throw new Error("claim failed");
          }
          const payload = (claimed.data ?? {}) as Record<string, unknown>;
          if (payload.ok !== true) {
            return { ok: false as const, code: String(payload.code ?? "claim_failed") };
          }
          return { ok: true as const, job: asSnapshot(payload) };
        },
        async revalidate(jobId) {
          const checked = await client.rpc("revalidate_communication_send_job", {
            p_job_id: jobId,
          });
          if (checked.error) {
            throw new Error("eligibility unavailable");
          }
          const payload = (checked.data ?? {}) as {
            ok?: boolean;
            eligible?: boolean;
            cancelled?: boolean;
            skip_reason?: string | null;
          };
          if (payload.ok !== true) {
            throw new Error("eligibility unavailable");
          }
          return {
            eligible: payload.eligible === true,
            cancelled: payload.cancelled === true,
            skipReason: payload.skip_reason ?? null,
          };
        },
        async markSubmitted(jobId, providerMessageId) {
          const completed = await client.rpc("complete_communication_e4d_test_job", {
            p_job_id: jobId,
            p_outcome: "submitted",
            p_provider_message_id: providerMessageId,
            p_error_code: null,
          });
          const payload = (completed.data ?? {}) as { ok?: boolean };
          if (completed.error || payload.ok !== true) {
            throw new Error("complete failed");
          }
        },
        async markReconcile(jobId, code, providerMessageId) {
          const completed = await client.rpc("complete_communication_e4d_test_job", {
            p_job_id: jobId,
            p_outcome: "reconcile",
            p_provider_message_id: providerMessageId ?? null,
            p_error_code: code,
          });
          const payload = (completed.data ?? {}) as { ok?: boolean };
          if (completed.error || payload.ok !== true) {
            throw new Error("complete failed");
          }
        },
      },
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 409 });
    }
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ ok: false, code: "e4d_failed" }, { status: 500 });
  }
}
