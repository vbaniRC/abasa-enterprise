/**
 * Production sending stays closed until a separate activation approval.
 * Deploying E4A code must not open this gate.
 */
export const COMMUNICATIONS_SENDING_ENABLED = false;

export const COMMUNICATIONS_DEFAULT_LIMITS = {
  clubDailyLimit: 200,
  campaignRecipientLimit: 100,
  maxBatchSize: 10,
  maxRetryAttempts: 5,
  maxQueuedPerClub: 500,
  claimLeaseSeconds: 300,
} as const;

export function isCommunicationsSendingEnabled(
  databaseFlag?: boolean | null
): boolean {
  return Boolean(COMMUNICATIONS_SENDING_ENABLED) && databaseFlag === true;
}
