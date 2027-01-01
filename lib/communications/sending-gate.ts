/**
 * Application sending gate. Everyday sending still requires
 * communication_platform_controls.sending_enabled to be true.
 */
export const COMMUNICATIONS_SENDING_ENABLED = true;

/**
 * Controlled E4D activation stays closed while general sending is open.
 * Database sending_enabled still has to be true before Confirm or the worker
 * can proceed.
 */
export const E4D_CONTROLLED_ACTIVATION_ENABLED = true;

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

export function isE4DControlledActivationEnabled(
  databaseFlag?: boolean | null
): boolean {
  return (
    Boolean(E4D_CONTROLLED_ACTIVATION_ENABLED) &&
    !COMMUNICATIONS_SENDING_ENABLED &&
    databaseFlag === true
  );
}
