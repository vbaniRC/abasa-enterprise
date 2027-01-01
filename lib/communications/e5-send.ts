import { E4D_TEST_DRAFT_ID } from "@/lib/communications/e4d-controlled-test";

export type EverydaySendPhase =
  | "queued"
  | "processing"
  | "sent"
  | "delivered"
  | "failed";

export function isHistoricalE4DDraft(draftId: string) {
  return draftId === E4D_TEST_DRAFT_ID;
}

/** One claimed job may spend the provider timeout plus eligibility checks. */
export const COMMUNICATIONS_JOB_BUDGET_MS = 20_000;

export function communicationsClaimLimit(
  remainingMs: number,
  maxBatchSize: number
) {
  if (!Number.isFinite(remainingMs) || remainingMs < COMMUNICATIONS_JOB_BUDGET_MS) {
    return 0;
  }
  const batch = Math.max(1, Math.floor(maxBatchSize) || 1);
  return Math.min(batch, Math.floor(remainingMs / COMMUNICATIONS_JOB_BUDGET_MS));
}

export function communicationsWorkerAuthorized(
  authorizationHeader: string,
  secrets: { workerSecret?: string | null; cronSecret?: string | null }
) {
  const header = authorizationHeader ?? "";
  const workerSecret = secrets.workerSecret?.trim() ?? "";
  const cronSecret = secrets.cronSecret?.trim() ?? "";
  if (workerSecret && header === `Bearer ${workerSecret}`) return true;
  if (cronSecret && header === `Bearer ${cronSecret}`) return true;
  return false;
}

export function shouldCloseFinishedE4DGates(input: {
  e4dOnlyConfirm: boolean;
  jobStatus: string | null;
  leaseActive: boolean;
  ownerSendInFlight: boolean;
  openedAtMs: number;
  nowMs: number;
}) {
  // General E5 sending uses sending_enabled with e4d_only_confirm left false.
  // Cleanup must ignore that session, including when the owner opens Emailing.
  if (!input.e4dOnlyConfirm) return false;
  if (input.leaseActive || input.ownerSendInFlight) return false;
  const sendWindowFresh =
    input.jobStatus === "queued" &&
    Number.isFinite(input.openedAtMs) &&
    input.nowMs - input.openedAtMs < 90_000;
  return !sendWindowFresh;
}

export function everydaySendPhase(input: {
  campaignStatus: string;
  recipientCount: number;
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  bouncedCount: number;
}): EverydaySendPhase {
  const failed =
    input.failedCount > 0 ||
    input.bouncedCount > 0 ||
    input.campaignStatus === "failed" ||
    input.campaignStatus === "bounced" ||
    input.campaignStatus === "complained";
  if (failed) return "failed";
  if (
    input.campaignStatus === "delivered" ||
    (input.recipientCount > 0 && input.deliveredCount === input.recipientCount)
  ) {
    return "delivered";
  }
  if (
    input.campaignStatus === "sent" ||
    (input.recipientCount > 0 &&
      input.deliveredCount + input.sentCount >= input.recipientCount &&
      input.sentCount > 0)
  ) {
    return "sent";
  }
  if (
    input.campaignStatus === "sending" ||
    input.sentCount > 0 ||
    input.deliveredCount > 0
  ) {
    return "processing";
  }
  return "queued";
}
