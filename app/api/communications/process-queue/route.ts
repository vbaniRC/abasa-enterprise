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

  let result;
  try {
    result = await processCommunicationQueue({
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
        if (claimed.error) {
          throw new Error("claim failed");
        }
        const payload = (claimed.data ?? {}) as { ok?: boolean; jobs?: unknown };
        if (payload.ok !== true) {
          throw new Error("claim failed");
        }
        const jobs = Array.isArray(payload.jobs)
          ? (payload.jobs as Record<string, unknown>[])
          : [];
        return jobs.map((job) => ({
          id: String(job.job_id),
          clubId: String(job.club_id),
          campaignId: String(job.campaign_id),
          messageId: String(job.message_id),
          idempotencyKey: String(job.idempotency_key),
          attemptCount: Number(job.attempt_count ?? 0),
          priorUnknown: job.prior_unknown === true,
          status:
            job.message_status === "cancelled" || job.status === "cancelled"
              ? "cancelled"
              : "claimed",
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
      async isCancelled(jobId) {
        const inspected = await client.rpc("inspect_communication_send_job", {
          p_job_id: jobId,
        });
        if (inspected.error) {
          throw new Error("inspect failed");
        }
        const payload = (inspected.data ?? {}) as {
          ok?: boolean;
          status?: string;
          message_status?: string;
        };
        if (payload.ok !== true) {
          throw new Error("inspect failed");
        }
        return payload.status === "cancelled" || payload.message_status === "cancelled";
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
        await completeJob(client, jobId, "submitted", providerMessageId, null);
      },
      async markRetry(jobId, _delayMs, code) {
        await completeJob(client, jobId, "retry", null, code);
      },
      async markUnknown(jobId, code) {
        await completeJob(client, jobId, "unknown", null, code);
      },
      async markDead(jobId, code) {
        await completeJob(client, jobId, "dead", null, code);
      },
      async markSuppressed(jobId, code) {
        await completeJob(client, jobId, "suppressed", null, code);
      },
    },
    });
  } catch {
    return NextResponse.json({ ok: false, code: "queue_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, ...result });
}

async function completeJob(
  client: {
    rpc: (
      fn: string,
      args: Record<string, unknown>
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  },
  jobId: string,
  outcome: string,
  providerMessageId: string | null,
  errorCode: string | null
) {
  const completed = await client.rpc("complete_communication_send_job", {
    p_job_id: jobId,
    p_outcome: outcome,
    p_provider_message_id: providerMessageId,
    p_error_code: errorCode,
  });
  if (completed.error) {
    throw new Error("complete failed");
  }
  const payload = (completed.data ?? {}) as { ok?: boolean };
  if (payload.ok !== true) {
    throw new Error("complete failed");
  }
}
