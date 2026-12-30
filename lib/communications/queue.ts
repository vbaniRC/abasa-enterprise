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
  status: "queued" | "claimed" | "retry" | "submitted" | "unknown" | "dead" | "cancelled";
  providerMessageId: string | null;
  message: OutboundEmailMessage;
};

export type QueueStore = {
  claim: (workerId: string, limit: number) => Promise<QueueJob[]>;
  isCancelled?: (jobId: string) => Promise<boolean>;
  markSubmitted: (jobId: string, providerMessageId: string) => Promise<void>;
  markRetry: (jobId: string, delayMs: number, code: string) => Promise<void>;
  markUnknown: (jobId: string, code: string) => Promise<void>;
  markDead: (jobId: string, code: string) => Promise<void>;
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
    if (job.status === "cancelled") {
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
