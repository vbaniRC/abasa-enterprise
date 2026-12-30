import { COMMUNICATIONS_DEFAULT_LIMITS } from "@/lib/communications/sending-gate";

export type SendingLimits = {
  clubDailyLimit: number;
  campaignRecipientLimit: number;
  maxBatchSize: number;
  maxRetryAttempts: number;
  maxQueuedPerClub: number;
};

export function resolveSendingLimits(
  input?: Partial<SendingLimits> | null
): SendingLimits {
  return {
    clubDailyLimit: positive(
      input?.clubDailyLimit,
      COMMUNICATIONS_DEFAULT_LIMITS.clubDailyLimit
    ),
    campaignRecipientLimit: positive(
      input?.campaignRecipientLimit,
      COMMUNICATIONS_DEFAULT_LIMITS.campaignRecipientLimit
    ),
    maxBatchSize: positive(
      input?.maxBatchSize,
      COMMUNICATIONS_DEFAULT_LIMITS.maxBatchSize
    ),
    maxRetryAttempts: positive(
      input?.maxRetryAttempts,
      COMMUNICATIONS_DEFAULT_LIMITS.maxRetryAttempts
    ),
    maxQueuedPerClub: positive(
      input?.maxQueuedPerClub,
      COMMUNICATIONS_DEFAULT_LIMITS.maxQueuedPerClub
    ),
  };
}

function positive(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Number(value) : fallback;
}

export function retryDelayMs(attempt: number) {
  const bounded = Math.max(1, Math.min(attempt, 8));
  return Math.min(60 * 60 * 1000, 1000 * 2 ** bounded);
}

export function evaluateSendingLimits(input: {
  limits: SendingLimits;
  eligibleCount: number;
  clubSentToday: number;
  clubQueued: number;
}): { ok: true } | { ok: false; code: string } {
  if (input.eligibleCount <= 0) {
    return { ok: false, code: "no_eligible_recipients" };
  }
  if (input.eligibleCount > input.limits.campaignRecipientLimit) {
    return { ok: false, code: "campaign_limit" };
  }
  if (input.clubSentToday + input.eligibleCount > input.limits.clubDailyLimit) {
    return { ok: false, code: "daily_limit" };
  }
  if (input.clubQueued + input.eligibleCount > input.limits.maxQueuedPerClub) {
    return { ok: false, code: "queue_limit" };
  }
  return { ok: true };
}
