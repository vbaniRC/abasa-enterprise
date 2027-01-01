"use server";

import { revalidatePath } from "next/cache";

import { getDashboardAccess, isClubOwnerProfile } from "@/app/dashboard/_lib/authz";
import {
  getMembersAdminClient,
} from "@/app/dashboard/members/_lib/server";
import {
  E4D_TEST_CAMPAIGN_ID,
  E4D_TEST_CLUB_ID,
  E4D_TEST_JOB_ID,
  E4D_TEST_MESSAGE_ID,
} from "@/lib/communications/e4d-controlled-test";
import {
  runE4DOwnerSend,
  type E4DOwnerMessageState,
  type E4DOwnerSendView,
} from "@/lib/communications/e4d-owner-send";
import { shouldCloseFinishedE4DGates } from "@/lib/communications/e5-send";
import { runE4DControlledTestWorker } from "@/lib/communications/e4d-worker-run";

const EMAILING_PATH = "/dashboard/communications/emailing";
const WORKER_TIMEOUT_MS = 25000;
const DELIVERY_POLL_MS = 1500;
const DELIVERY_POLL_ATTEMPTS = 4;

let ownerSendInFlight = false;

type QueryResult = {
  data: Record<string, unknown> | Record<string, unknown>[] | null;
  error: { message: string } | null;
};

type FilterBuilder = {
  eq: (column: string, value: string | boolean) => FilterBuilder;
  select: (columns: string) => FilterBuilder;
  maybeSingle: () => Promise<QueryResult>;
} & PromiseLike<QueryResult>;

type DbClient = {
  from: (table: string) => {
    select: (columns: string) => FilterBuilder;
    update: (values: Record<string, unknown>) => FilterBuilder;
  };
};

function adminClient() {
  return getMembersAdminClient() as unknown as DbClient;
}

async function readJob() {
  const job = await adminClient()
    .from("communication_send_jobs")
    .select(
      "id, campaign_id, message_id, status, attempt_count, provider_outcome_unknown, lease_expires_at"
    )
    .eq("id", E4D_TEST_JOB_ID)
    .eq("campaign_id", E4D_TEST_CAMPAIGN_ID)
    .maybeSingle();
  if (job.error || !job.data || Array.isArray(job.data)) return null;

  const message = await adminClient()
    .from("communication_messages")
    .select("recipient_email")
    .eq("id", E4D_TEST_MESSAGE_ID)
    .eq("campaign_id", E4D_TEST_CAMPAIGN_ID)
    .maybeSingle();

  return {
    jobId: String(job.data.id),
    campaignId: String(job.data.campaign_id),
    messageId: String(job.data.message_id),
    status: String(job.data.status),
    attemptCount: Number(job.data.attempt_count ?? 0),
    providerOutcomeUnknown: job.data.provider_outcome_unknown === true,
    leaseExpiresAt: job.data.lease_expires_at
      ? String(job.data.lease_expires_at)
      : null,
    recipientEmail:
      message.data && !Array.isArray(message.data) && message.data.recipient_email
        ? String(message.data.recipient_email)
        : null,
  };
}

async function readMessage(): Promise<E4DOwnerMessageState | null> {
  const message = await adminClient()
    .from("communication_messages")
    .select("id, campaign_id, status, recipient_email, provider_message_id")
    .eq("id", E4D_TEST_MESSAGE_ID)
    .eq("campaign_id", E4D_TEST_CAMPAIGN_ID)
    .eq("club_id", E4D_TEST_CLUB_ID)
    .maybeSingle();
  if (message.error || !message.data || Array.isArray(message.data)) return null;

  const events = await adminClient()
    .from("communication_delivery_events")
    .select("event_type")
    .eq("message_id", E4D_TEST_MESSAGE_ID)
    .eq("club_id", E4D_TEST_CLUB_ID);

  return {
    messageId: String(message.data.id),
    campaignId: String(message.data.campaign_id),
    status: String(message.data.status),
    recipientEmail: message.data.recipient_email
      ? String(message.data.recipient_email)
      : null,
    providerMessageId: message.data.provider_message_id
      ? String(message.data.provider_message_id)
      : null,
    deliveredEvent: (Array.isArray(events.data) ? events.data : []).some(
      (row) => row.event_type === "delivered"
    ),
    failedEvent: (Array.isArray(events.data) ? events.data : []).some((row) =>
      ["bounced", "failed", "complained"].includes(String(row.event_type ?? ""))
    ),
  };
}

async function setGates(sendingEnabled: boolean, e4dOnlyConfirm: boolean) {
  const updated = await adminClient()
    .from("communication_platform_controls")
    .update({
      sending_enabled: sendingEnabled,
      e4d_only_confirm: e4dOnlyConfirm,
      ...(sendingEnabled ? { updated_at: new Date().toISOString() } : {}),
    })
    .eq("id", true)
    .select("sending_enabled, e4d_only_confirm")
    .maybeSingle();
  return (
    !updated.error &&
    updated.data &&
    !Array.isArray(updated.data) &&
    updated.data.sending_enabled === sendingEnabled &&
    updated.data.e4d_only_confirm === e4dOnlyConfirm
  );
}

async function openGates() {
  const confirmLocked = await setGates(false, true);
  if (!confirmLocked) return false;
  return setGates(true, true);
}

async function closeGates() {
  const sendingClosed = await setGates(false, true);
  const confirmClosed = await setGates(false, false);
  return sendingClosed && confirmClosed;
}

async function invokeWorkerOnce() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      runE4DControlledTestWorker(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), WORKER_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function waitForDelivery() {
  for (let attempt = 0; attempt < DELIVERY_POLL_ATTEMPTS; attempt += 1) {
    const message = await readMessage();
    if (
      message?.status === "delivered" ||
      message?.deliveredEvent ||
      message?.failedEvent ||
      ["bounced", "failed", "complained"].includes(message?.status ?? "")
    ) {
      return message;
    }
    await new Promise((resolve) => setTimeout(resolve, DELIVERY_POLL_MS));
  }
  return readMessage();
}

export async function closeFinishedE4DGates() {
  const access = await getDashboardAccess();
  if (!access.profile || !isClubOwnerProfile(access.profile)) return;
  if (access.clubId !== E4D_TEST_CLUB_ID) return;

  const job = await readJob();
  const leaseActive =
    job?.status === "claimed" &&
    Boolean(job.leaseExpiresAt) &&
    Date.parse(job.leaseExpiresAt ?? "") > Date.now();
  if (leaseActive || ownerSendInFlight) return;

  const controls = await adminClient()
    .from("communication_platform_controls")
    .select("sending_enabled, e4d_only_confirm, updated_at")
    .eq("id", true)
    .maybeSingle();
  const row = controls.data && !Array.isArray(controls.data) ? controls.data : null;
  const openedAt = row?.updated_at ? Date.parse(String(row.updated_at)) : Number.NaN;
  if (
    !shouldCloseFinishedE4DGates({
      e4dOnlyConfirm: row?.e4d_only_confirm === true,
      jobStatus: job?.status ?? null,
      leaseActive,
      ownerSendInFlight,
      openedAtMs: openedAt,
      nowMs: Date.now(),
    })
  ) {
    return;
  }

  await closeGates();
}

function isNextRedirect(error: unknown) {
  return Boolean(
    error &&
      typeof error === "object" &&
      "digest" in error &&
      String((error as { digest?: unknown }).digest ?? "").startsWith("NEXT_REDIRECT")
  );
}

export async function sendE4DTestEmailAction(): Promise<E4DOwnerSendView> {
  let access;
  try {
    access = await getDashboardAccess();
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    return {
      outcome: "blocked",
      code: "send_not_started",
      providerAccepted: false,
      deliveryProven: false,
      terminal: false,
    };
  }
  const isOwner = Boolean(access.profile && isClubOwnerProfile(access.profile));
  if (!isOwner || access.clubId !== E4D_TEST_CLUB_ID) {
    return {
      outcome: "blocked",
      code: "forbidden",
      providerAccepted: false,
      deliveryProven: false,
      terminal: false,
    };
  }

  if (ownerSendInFlight) {
    return {
      outcome: "blocked",
      code: "in_flight",
      providerAccepted: false,
      deliveryProven: false,
      terminal: false,
    };
  }

  ownerSendInFlight = true;
  try {
    const result = await runE4DOwnerSend({
      isOwner,
      clubId: access.clubId,
      readJob,
      readMessage,
      openGates,
      closeGates,
      invokeWorkerOnce,
      waitForDelivery,
    });
    revalidatePath(EMAILING_PATH);
    return result;
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    const job = await readJob().catch(() => null);
    const untouched =
      job?.status === "queued" &&
      job.attemptCount === 0 &&
      job.providerOutcomeUnknown !== true;
    const closed = await closeGates();
    if (!closed) {
      return {
        outcome: untouched ? "blocked" : "outcome_unknown",
        code: "gates_still_open",
        providerAccepted: false,
        deliveryProven: false,
        terminal: true,
      };
    }
    return {
      outcome: untouched ? "blocked" : "outcome_unknown",
      code: untouched ? "send_not_started" : "reconcile",
      providerAccepted: false,
      deliveryProven: false,
      terminal: !untouched,
    };
  } finally {
    ownerSendInFlight = false;
  }
}
