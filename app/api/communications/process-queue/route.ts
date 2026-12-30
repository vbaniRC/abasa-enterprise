import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

import { processCommunicationQueue } from "@/lib/communications/queue";
import { getCommunicationsProvider } from "@/lib/communications/resend-adapter";
import {
  COMMUNICATIONS_DEFAULT_LIMITS,
  isCommunicationsSendingEnabled,
} from "@/lib/communications/sending-gate";

export const dynamic = "force-dynamic";

function authorized(request: Request) {
  const secret = process.env.COMMUNICATIONS_WORKER_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  return header === `Bearer ${secret}`;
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
    .select("sending_enabled, verified_sending_domain, max_batch_size, max_retry_attempts")
    .eq("id", true)
    .maybeSingle();

  const sendingEnabled = isCommunicationsSendingEnabled(
    controls.data?.sending_enabled === true
  );
  if (!sendingEnabled) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      code: "sending_disabled",
    });
  }

  const provider = getCommunicationsProvider({
    sendingEnabled,
    verifiedDomain: controls.data?.verified_sending_domain ?? null,
  });

  const result = await processCommunicationQueue({
    provider,
    workerId: "vercel-communications-worker",
    sendingEnabled,
    maxBatchSize:
      Number(controls.data?.max_batch_size) ||
      COMMUNICATIONS_DEFAULT_LIMITS.maxBatchSize,
    maxRetryAttempts:
      Number(controls.data?.max_retry_attempts) ||
      COMMUNICATIONS_DEFAULT_LIMITS.maxRetryAttempts,
    store: {
      async claim(workerId, limit) {
        const claimed = await client.rpc("claim_communication_send_jobs", {
          p_worker_id: workerId,
          p_limit: limit,
        });
        const jobs = Array.isArray((claimed.data as { jobs?: unknown })?.jobs)
          ? ((claimed.data as { jobs: Record<string, unknown>[] }).jobs)
          : [];
        return jobs.map((job) => ({
          id: String(job.job_id),
          clubId: String(job.club_id),
          campaignId: String(job.campaign_id),
          messageId: String(job.message_id),
          idempotencyKey: String(job.idempotency_key),
          attemptCount: Number(job.attempt_count ?? 0),
          status: "claimed",
          providerMessageId: job.provider_message_id
            ? String(job.provider_message_id)
            : null,
          message: {
            idempotencyKey: String(job.idempotency_key),
            fromDisplayName: String(job.from_display_name ?? ""),
            fromAddress: String(job.from_address ?? ""),
            to: String(job.recipient_email ?? ""),
            replyTo: job.reply_to_email ? String(job.reply_to_email) : null,
            subject: String(job.subject ?? ""),
            html: String(job.html ?? ""),
            text: String(job.text ?? ""),
          },
        }));
      },
      async markSubmitted(jobId, providerMessageId) {
        await client.rpc("complete_communication_send_job", {
          p_job_id: jobId,
          p_outcome: "submitted",
          p_provider_message_id: providerMessageId,
          p_error_code: null,
        });
      },
      async markRetry(jobId, _delayMs, code) {
        await client.rpc("complete_communication_send_job", {
          p_job_id: jobId,
          p_outcome: "retry",
          p_provider_message_id: null,
          p_error_code: code,
        });
      },
      async markUnknown(jobId, code) {
        await client.rpc("complete_communication_send_job", {
          p_job_id: jobId,
          p_outcome: "unknown",
          p_provider_message_id: null,
          p_error_code: code,
        });
      },
      async markDead(jobId, code) {
        await client.rpc("complete_communication_send_job", {
          p_job_id: jobId,
          p_outcome: "dead",
          p_provider_message_id: null,
          p_error_code: code,
        });
      },
    },
  });

  return NextResponse.json({ ok: true, ...result });
}
