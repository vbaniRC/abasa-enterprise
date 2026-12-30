import { retryDelayMs } from "@/lib/communications/limits";
import type { CommunicationsProvider } from "@/lib/communications/provider";
import type { OutboundEmailMessage } from "@/lib/communications/types";

export type QueueJob = {
  id: string;
  clubId: string;
  campaignId: string;
  messageId: string;
  idempotencyKey: string;
  attemptCount: number;
  status:
    | "queued"
    | "claimed"
    | "retry"
    | "submitted"
    | "unknown"
    | "dead"
    | "cancelled"
    | "reconcile";
  priorUnknown?: boolean;
  providerMessageId: string | null;
  message: OutboundEmailMessage;
};

export type SendEligibility = {
  eligible: boolean;
  cancelled?: boolean;
  skipReason?: string | null;
};

export type QueueStore = {
  claim: (workerId: string, limit: number) => Promise<QueueJob[]>;
  isCancelled?: (jobId: string) => Promise<boolean>;
  revalidate?: (jobId: string) => Promise<SendEligibility>;
  markSubmitted: (jobId: string, providerMessageId: string) => Promise<void>;
  markRetry: (jobId: string, delayMs: number, code: string) => Promise<void>;
  markUnknown: (jobId: string, code: string) => Promise<void>;
  markDead: (jobId: string, code: string) => Promise<void>;
  markSuppressed?: (jobId: string, code: string) => Promise<void>;
};

export async function processCommunicationQueue(input: {
  provider: CommunicationsProvider;
  store: QueueStore;
  workerId: string;
  sendingEnabled: boolean;
  maxBatchSize: number;
  maxRetryAttempts: number;
}): Promise<{ processed: number; skipped: boolean }> {
  if (!input.sendingEnabled) {
    return { processed: 0, skipped: true };
  }

  const jobs = await input.store.claim(input.workerId, input.maxBatchSize);
  let processed = 0;

  for (const job of jobs) {
    if (job.status === "cancelled" || job.status === "reconcile") {
      continue;
    }
    if (input.store.isCancelled && (await input.store.isCancelled(job.id))) {
      continue;
    }
    if (job.providerMessageId) {
      await input.store.markSubmitted(job.id, job.providerMessageId);
      processed += 1;
      continue;
    }
    if (job.attemptCount > input.maxRetryAttempts) {
      await input.store.markUnknown(job.id, "unknown_exhausted");
      processed += 1;
      continue;
    }

    if (input.store.revalidate) {
      let eligibility: SendEligibility;
      try {
        eligibility = await input.store.revalidate(job.id);
      } catch {
        if (job.priorUnknown) {
          await input.store.markUnknown(job.id, "eligibility_unavailable");
        } else if (job.attemptCount < input.maxRetryAttempts) {
          await input.store.markRetry(
            job.id,
            retryDelayMs(job.attemptCount + 1),
            "eligibility_unavailable"
          );
        } else {
          await input.store.markDead(job.id, "eligibility_unavailable");
        }
        processed += 1;
        continue;
      }
      if (eligibility.cancelled) {
        continue;
      }
      if (!eligibility.eligible) {
        const code = eligibility.skipReason || "suppressed";
        // SQL reconciles when the job already has an unknown provider outcome.
        // Do not overwrite that durable marker with the skip reason.
        if (input.store.markSuppressed) {
          await input.store.markSuppressed(job.id, code);
        } else if (job.priorUnknown) {
          await input.store.markUnknown(job.id, code);
        } else {
          await input.store.markDead(job.id, code);
        }
        processed += 1;
        continue;
      }
    }

    try {
      const result = await input.provider.sendSingle({
        ...job.message,
        idempotencyKey: job.idempotencyKey,
      });
      await input.store.markSubmitted(job.id, result.providerMessageId);
      processed += 1;
    } catch (error) {
      const normalized = input.provider.normalizeError(error);
      if (normalized.ambiguous) {
        await input.store.markUnknown(job.id, normalized.code);
        processed += 1;
        continue;
      }
      if (normalized.retryable && job.attemptCount < input.maxRetryAttempts) {
        await input.store.markRetry(
          job.id,
          retryDelayMs(job.attemptCount + 1),
          normalized.code
        );
        processed += 1;
        continue;
      }
      await input.store.markDead(job.id, normalized.code);
      processed += 1;
    }
  }

  return { processed, skipped: false };
}
