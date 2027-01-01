import { createClient } from "@supabase/supabase-js";

import { communicationsClaimLimit } from "@/lib/communications/e5-send";
import { processCommunicationQueue } from "@/lib/communications/queue";
import { getCommunicationsProvider } from "@/lib/communications/resend-adapter";
import {
  COMMUNICATIONS_DEFAULT_LIMITS,
  isCommunicationsSendingEnabled,
} from "@/lib/communications/sending-gate";

type AdminClient = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: boolean
      ) => {
        maybeSingle: () => Promise<{
          data: {
            sending_enabled?: boolean | null;
            verified_sending_domain?: string | null;
            max_batch_size?: number | null;
            max_retry_attempts?: number | null;
          } | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type QueueWorkerResult = {
  ok: boolean;
  skipped?: boolean;
  code?: string;
  processed: number;
  rounds: number;
};

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  }) as unknown as AdminClient;
}

async function completeJob(
  client: AdminClient,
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

async function processOneBatch(
  client: AdminClient,
  workerId: string,
  remainingMs: number
): Promise<QueueWorkerResult> {
  const controls = await client
    .from("communication_platform_controls")
    .select("sending_enabled, verified_sending_domain, max_batch_size, max_retry_attempts")
    .eq("id", true)
    .maybeSingle();

  const sendingEnabled = isCommunicationsSendingEnabled(
    controls.data?.sending_enabled === true
  );
  if (!sendingEnabled) {
    return {
      ok: true,
      skipped: true,
      code: "sending_disabled",
      processed: 0,
      rounds: 0,
    };
  }

  const maxBatchSize =
    Number(controls.data?.max_batch_size) || COMMUNICATIONS_DEFAULT_LIMITS.maxBatchSize;
  const claimLimit = communicationsClaimLimit(remainingMs, maxBatchSize);
  if (claimLimit < 1) {
    return {
      ok: true,
      code: "budget_exhausted",
      processed: 0,
      rounds: 0,
    };
  }
  const provider = getCommunicationsProvider({
    sendingEnabled,
    verifiedDomain: controls.data?.verified_sending_domain ?? null,
  });

  const result = await processCommunicationQueue({
    provider,
    workerId,
    sendingEnabled,
    maxBatchSize: claimLimit,
    maxRetryAttempts:
      Number(controls.data?.max_retry_attempts) ||
      COMMUNICATIONS_DEFAULT_LIMITS.maxRetryAttempts,
    store: {
      async claim(claimWorkerId, limit) {
        const claimed = await client.rpc("claim_communication_send_jobs", {
          p_worker_id: claimWorkerId,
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

  return {
    ok: true,
    skipped: result.skipped,
    processed: result.processed,
    rounds: 1,
  };
}

export async function runCommunicationsQueueWorker(input?: {
  workerId?: string;
  maxRounds?: number;
  budgetMs?: number;
}): Promise<QueueWorkerResult> {
  const client = adminClient();
  if (!client) {
    return { ok: false, code: "not_configured", processed: 0, rounds: 0 };
  }

  const workerId = input?.workerId ?? "vercel-communications-worker";
  const maxRounds = Math.max(1, input?.maxRounds ?? 1);
  const budgetMs = Math.max(1_000, input?.budgetMs ?? 30_000);
  const started = Date.now();
  let processed = 0;
  let rounds = 0;

  try {
    for (let round = 0; round < maxRounds; round += 1) {
      const remainingMs = budgetMs - (Date.now() - started);
      if (communicationsClaimLimit(remainingMs, 1) < 1) break;
      const batch = await processOneBatch(client, workerId, remainingMs);
      rounds += 1;
      if (!batch.ok) return { ...batch, processed, rounds };
      if (batch.skipped) {
        return {
          ok: true,
          skipped: true,
          code: batch.code,
          processed,
          rounds,
        };
      }
      processed += batch.processed;
      if (batch.processed === 0) break;
    }
  } catch {
    return { ok: false, code: "queue_failed", processed, rounds };
  }

  return { ok: true, processed, rounds };
}
