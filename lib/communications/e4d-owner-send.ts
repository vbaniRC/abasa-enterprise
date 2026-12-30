import {
  E4D_TEST_CAMPAIGN_ID,
  E4D_TEST_CLUB_ID,
  E4D_TEST_JOB_ID,
  E4D_TEST_MESSAGE_ID,
  E4D_TEST_RECIPIENT,
} from "@/lib/communications/e4d-controlled-test";
import type { E4DProcessResult } from "@/lib/communications/e4d-controlled-test";
import {
  COMMUNICATIONS_SENDING_ENABLED,
  E4D_CONTROLLED_ACTIVATION_ENABLED,
} from "@/lib/communications/sending-gate";

export type E4DOwnerOutcome =
  | "accepted"
  | "delivered"
  | "blocked"
  | "outcome_unknown";

export type E4DOwnerSendView = {
  outcome: E4DOwnerOutcome;
  code: string | null;
  providerAccepted: boolean;
  deliveryProven: boolean;
};

export type E4DOwnerJobState = {
  jobId: string;
  campaignId: string;
  messageId: string;
  status: string;
  attemptCount: number;
  providerOutcomeUnknown: boolean;
  recipientEmail: string | null;
};

export type E4DOwnerMessageState = {
  messageId: string;
  campaignId: string;
  status: string;
  recipientEmail: string | null;
  providerMessageId: string | null;
  deliveredEvent: boolean;
};

export type E4DOwnerSendDeps = {
  isOwner: boolean;
  clubId: string | null;
  readJob: () => Promise<E4DOwnerJobState | null>;
  readMessage: () => Promise<E4DOwnerMessageState | null>;
  openGates: () => Promise<boolean>;
  closeGates: () => Promise<boolean>;
  invokeWorkerOnce: () => Promise<E4DProcessResult | { ok: false; code: string }>;
  waitForDelivery?: () => Promise<E4DOwnerMessageState | null>;
};

export function e4dOwnerJobIsAuthorised(job: E4DOwnerJobState | null) {
  return Boolean(
    job &&
      job.jobId === E4D_TEST_JOB_ID &&
      job.campaignId === E4D_TEST_CAMPAIGN_ID &&
      job.messageId === E4D_TEST_MESSAGE_ID &&
      (job.recipientEmail ?? "").trim().toLowerCase() === E4D_TEST_RECIPIENT
  );
}

export function e4dOwnerMessageIsAuthorised(message: E4DOwnerMessageState | null) {
  return Boolean(
    message &&
      message.messageId === E4D_TEST_MESSAGE_ID &&
      message.campaignId === E4D_TEST_CAMPAIGN_ID &&
      (message.recipientEmail ?? "").trim().toLowerCase() === E4D_TEST_RECIPIENT
  );
}

export function classifyE4DOwnerDelivery(
  message: E4DOwnerMessageState | null
): E4DOwnerSendView | null {
  if (!e4dOwnerMessageIsAuthorised(message) || !message) return null;
  if (message.status === "delivered" || message.deliveredEvent) {
    return {
      outcome: "delivered",
      code: null,
      providerAccepted: true,
      deliveryProven: true,
    };
  }
  if (
    message.providerMessageId &&
    ["sending", "sent"].includes(message.status)
  ) {
    return {
      outcome: "accepted",
      code: null,
      providerAccepted: true,
      deliveryProven: false,
    };
  }
  return null;
}

function blocked(code: string): E4DOwnerSendView {
  return {
    outcome: "blocked",
    code,
    providerAccepted: false,
    deliveryProven: false,
  };
}

function unknown(code: string): E4DOwnerSendView {
  return {
    outcome: "outcome_unknown",
    code,
    providerAccepted: false,
    deliveryProven: false,
  };
}

export async function runE4DOwnerSend(
  deps: E4DOwnerSendDeps
): Promise<E4DOwnerSendView> {
  if (!deps.isOwner || deps.clubId !== E4D_TEST_CLUB_ID) {
    return blocked("forbidden");
  }
  if (!E4D_CONTROLLED_ACTIVATION_ENABLED || COMMUNICATIONS_SENDING_ENABLED) {
    return blocked("sending_disabled");
  }

  const job = await deps.readJob();
  const message = await deps.readMessage();
  if (!e4dOwnerJobIsAuthorised(job) || !e4dOwnerMessageIsAuthorised(message)) {
    return blocked("not_authorised");
  }

  const alreadyDelivered = classifyE4DOwnerDelivery(message);
  if (alreadyDelivered?.outcome === "delivered") {
    await deps.closeGates();
    return alreadyDelivered;
  }
  if (
    !job ||
    job.status !== "queued" ||
    job.attemptCount !== 0 ||
    job.providerOutcomeUnknown
  ) {
    await deps.closeGates();
    if (alreadyDelivered) return alreadyDelivered;
    if (job?.providerOutcomeUnknown || job?.status === "reconcile") {
      return unknown("reconcile");
    }
    return blocked("already_attempted");
  }

  let workerResult: E4DProcessResult | { ok: false; code: string } | null = null;
  let timedOut = false;
  try {
    const opened = await deps.openGates();
    if (!opened) {
      return blocked("gate_open_failed");
    }
    try {
      workerResult = await deps.invokeWorkerOnce();
    } catch {
      timedOut = true;
    }
  } finally {
    await deps.closeGates();
  }

  if (timedOut || !workerResult) {
    return unknown("timeout");
  }
  if (workerResult.ok && workerResult.skipped && workerResult.code === "sending_disabled") {
    return blocked("sending_disabled");
  }
  if (!workerResult.ok) {
    if (
      workerResult.code === "reconcile" ||
      workerResult.code === "e4d_failed" ||
      workerResult.code === "timeout"
    ) {
      return unknown(workerResult.code);
    }
    return blocked(workerResult.code);
  }

  const latest =
    (deps.waitForDelivery ? await deps.waitForDelivery() : null) ??
    (await deps.readMessage());
  const classified = classifyE4DOwnerDelivery(latest);
  if (classified) return classified;
  if (workerResult.providerAccepted && workerResult.providerMessageId) {
    return {
      outcome: "accepted",
      code: null,
      providerAccepted: true,
      deliveryProven: false,
    };
  }
  return unknown("reconcile");
}
