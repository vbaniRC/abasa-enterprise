import { E4D_CONTROLLED_ACTIVATION_ENABLED } from "@/lib/communications/sending-gate";
import type { CommunicationsProvider } from "@/lib/communications/provider";
import type { OutboundEmailMessage } from "@/lib/communications/types";

export const E4D_TEST_CLUB_ID = "8d68c250-ee1d-4f72-b2f1-474078e4a177";
export const E4D_TEST_CAMPAIGN_ID = "2b391b43-afcf-4344-a4da-ee8fa449c0d4";
export const E4D_TEST_JOB_ID = "43d859ae-5c23-4591-bd92-4588c0a2b2ae";
export const E4D_TEST_MESSAGE_ID = "e3e96e1c-bcbf-488c-b723-a2e80257f6e0";
export const E4D_TEST_DRAFT_ID = "2e3f98a5-deeb-4e70-99bd-10522705c9f9";
export const E4D_TEST_COACH_ID = "933fc3d0-47f9-454e-a1bc-45e72c02cdb3";
export const E4D_TEST_RECIPIENT = "vesna@gkaura.com";
export const E4D_TEST_SUBJECT = "ABASA Communications E4D - Controlled Delivery Test";
export const E4D_TEST_FROM_ADDRESS = "notifications@mail.a-basa.com";
export const E4D_TEST_DOMAIN = "mail.a-basa.com";
export const E4D_TEST_IDEMPOTENCY_KEY = "e4d:controlled-delivery:v1:vesna@gkaura.com";
export const E4D_TEST_BODY = [
  "This is an authorised ABASA Communications E4D test message.",
  "",
  "Recipient: vesna@gkaura.com",
  "",
  "Purpose: Verification of Resend delivery and webhook processing.",
  "",
  "No action is required.",
  "",
  "ABASA Communications",
].join("\n");

export type E4DRecipientSelection = {
  memberIds?: unknown;
  parentIds?: unknown;
  coachIds?: unknown;
  groupIds?: unknown;
  programIds?: unknown;
  includeLinkedGuardians?: unknown;
};

export type E4DJobSnapshot = {
  jobId: string;
  clubId: string;
  status: string;
  attemptCount: number;
  recipientEmail: string | null;
  sourceKind: string | null;
  coachId: string | null;
  subject: string | null;
  text: string | null;
  html: string | null;
  fromDisplayName: string | null;
  fromAddress: string | null;
  replyTo: string | null;
  category: string | null;
  replyMode: string | null;
  brandingEnabled: boolean | null;
  selection: E4DRecipientSelection | null;
  attachmentCount: number;
  eligibleRecipientCount: number;
  activeJobCount: number;
  providerMessageId: string | null;
};

export type E4DClaimResult =
  | { ok: true; job: E4DJobSnapshot }
  | { ok: false; code: string };

export type E4DStore = {
  readControls: () => Promise<{
    sendingEnabled: boolean;
    fromAddress: string | null;
    verifiedDomain: string | null;
  }>;
  claimAuthorisedJob: (workerId: string) => Promise<E4DClaimResult>;
  revalidate: (jobId: string) => Promise<{ eligible: boolean; cancelled?: boolean; skipReason?: string | null }>;
  markSubmitted: (jobId: string, providerMessageId: string) => Promise<void>;
  markReconcile: (
    jobId: string,
    code: string,
    providerMessageId?: string | null
  ) => Promise<void>;
};

export type E4DProcessResult =
  | {
      ok: true;
      skipped?: boolean;
      code?: string;
      jobId?: string;
      providerMessageId?: string;
      providerAccepted?: boolean;
      deliveryProven?: boolean;
      status?: string;
    }
  | { ok: false; code: string };

function asIdList(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

export function normalizeE4DText(value: string | null | undefined) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function e4dSelectionIsAuthorised(selection: E4DRecipientSelection | null | undefined) {
  if (!selection) return false;
  const coachIds = asIdList(selection.coachIds);
  return (
    asIdList(selection.memberIds).length === 0 &&
    asIdList(selection.parentIds).length === 0 &&
    asIdList(selection.groupIds).length === 0 &&
    asIdList(selection.programIds).length === 0 &&
    coachIds.length === 1 &&
    coachIds[0] === E4D_TEST_COACH_ID &&
    selection.includeLinkedGuardians === false
  );
}

export type E4DConfirmSnapshot = {
  draftId: string;
  campaignId: string | null;
  clubId: string;
  status: string | null;
  category: string | null;
  replyMode: string | null;
  subject: string | null;
  text: string | null;
  html: string | null;
  brandingEnabled: boolean | null;
  selection: E4DRecipientSelection | null;
  attachmentCount: number;
  eligibleRecipientCount: number;
  recipientEmail: string | null;
  sourceKind: string | null;
  coachId: string | null;
  activeJobCount: number;
  fromAddress: string | null;
  verifiedDomain: string | null;
};

export function validateE4DConfirmSnapshot(
  snapshot: E4DConfirmSnapshot
): { ok: true } | { ok: false; code: string } {
  if (snapshot.draftId !== E4D_TEST_DRAFT_ID) {
    return { ok: false, code: "not_authorised" };
  }
  if (snapshot.campaignId !== E4D_TEST_CAMPAIGN_ID) {
    return { ok: false, code: "wrong_campaign" };
  }
  if (snapshot.clubId !== E4D_TEST_CLUB_ID) {
    return { ok: false, code: "wrong_club" };
  }
  if (snapshot.status !== "draft") {
    return { ok: false, code: "already_submitted" };
  }
  if (snapshot.activeJobCount !== 0) {
    return { ok: false, code: "active_jobs" };
  }
  if (snapshot.eligibleRecipientCount !== 1) {
    return { ok: false, code: "recipient_count" };
  }
  if ((snapshot.recipientEmail ?? "").trim().toLowerCase() !== E4D_TEST_RECIPIENT) {
    return { ok: false, code: "wrong_recipient" };
  }
  if (snapshot.sourceKind !== "coach" || snapshot.coachId !== E4D_TEST_COACH_ID) {
    return { ok: false, code: "wrong_source" };
  }
  if (!e4dSelectionIsAuthorised(snapshot.selection)) {
    return { ok: false, code: "audience_expansion" };
  }
  if (snapshot.category !== "operational") {
    return { ok: false, code: "wrong_category" };
  }
  if (snapshot.replyMode !== "no_reply") {
    return { ok: false, code: "reply_not_allowed" };
  }
  if (snapshot.brandingEnabled !== false) {
    return { ok: false, code: "branding_not_allowed" };
  }
  if ((snapshot.subject ?? "").trim() !== E4D_TEST_SUBJECT) {
    return { ok: false, code: "wrong_subject" };
  }
  if (normalizeE4DText(snapshot.text) !== normalizeE4DText(E4D_TEST_BODY)) {
    return { ok: false, code: "wrong_body" };
  }
  if (
    normalizeE4DText(String(snapshot.html ?? "").replace(/<[^>]+>/g, " ")) !==
    normalizeE4DText(E4D_TEST_BODY)
  ) {
    return { ok: false, code: "wrong_body" };
  }
  if (snapshot.attachmentCount !== 0) {
    return { ok: false, code: "attachments_not_allowed" };
  }
  if (
    (snapshot.fromAddress ?? "").trim().toLowerCase() !== E4D_TEST_FROM_ADDRESS ||
    (snapshot.verifiedDomain ?? "").trim().toLowerCase() !== E4D_TEST_DOMAIN
  ) {
    return { ok: false, code: "sender_not_configured" };
  }
  return { ok: true };
}

export function validateE4DJobSnapshot(job: E4DJobSnapshot): { ok: true } | { ok: false; code: string } {
  if (job.activeJobCount !== 1) {
    return { ok: false, code: "unrelated_jobs" };
  }
  if (job.clubId !== E4D_TEST_CLUB_ID) {
    return { ok: false, code: "wrong_club" };
  }
  if (job.eligibleRecipientCount !== 1) {
    return { ok: false, code: "recipient_count" };
  }
  if ((job.recipientEmail ?? "").trim().toLowerCase() !== E4D_TEST_RECIPIENT) {
    return { ok: false, code: "wrong_recipient" };
  }
  if (job.sourceKind !== "coach" || job.coachId !== E4D_TEST_COACH_ID) {
    return { ok: false, code: "wrong_source" };
  }
  if (!e4dSelectionIsAuthorised(job.selection)) {
    return { ok: false, code: "audience_expansion" };
  }
  if (job.category !== "operational") {
    return { ok: false, code: "wrong_category" };
  }
  if (job.replyMode !== "no_reply" || job.replyTo) {
    return { ok: false, code: "reply_not_allowed" };
  }
  if (job.brandingEnabled !== false) {
    return { ok: false, code: "branding_not_allowed" };
  }
  if ((job.subject ?? "").trim() !== E4D_TEST_SUBJECT) {
    return { ok: false, code: "wrong_subject" };
  }
  if (normalizeE4DText(job.text) !== normalizeE4DText(E4D_TEST_BODY)) {
    return { ok: false, code: "wrong_body" };
  }
  if (
    normalizeE4DText(String(job.html ?? "").replace(/<[^>]+>/g, " ")) !==
    normalizeE4DText(E4D_TEST_BODY)
  ) {
    return { ok: false, code: "wrong_body" };
  }
  if (/<img\b/i.test(job.html ?? "") || /\b(cc|bcc)\s*:/i.test(`${job.html ?? ""}\n${job.text ?? ""}`)) {
    return { ok: false, code: "forbidden_content" };
  }
  if (job.attachmentCount !== 0) {
    return { ok: false, code: "attachments_not_allowed" };
  }
  if ((job.fromAddress ?? "").trim().toLowerCase() !== E4D_TEST_FROM_ADDRESS) {
    return { ok: false, code: "wrong_sender" };
  }
  if (job.providerMessageId) {
    return { ok: false, code: "already_submitted" };
  }
  if (job.attemptCount > 1) {
    return { ok: false, code: "already_attempted" };
  }
  return { ok: true };
}

export function buildE4DOutboundMessage(job: E4DJobSnapshot): OutboundEmailMessage {
  return {
    idempotencyKey: E4D_TEST_IDEMPOTENCY_KEY,
    fromDisplayName: job.fromDisplayName?.trim() || "ABASA",
    fromAddress: E4D_TEST_FROM_ADDRESS,
    to: E4D_TEST_RECIPIENT,
    replyTo: null,
    subject: E4D_TEST_SUBJECT,
    html: E4D_TEST_BODY.split("\n\n")
      .map((paragraph) => `<p>${paragraph}</p>`)
      .join(""),
    text: E4D_TEST_BODY,
  };
}

export async function executeE4DAuthorisedSend(input: {
  provider: CommunicationsProvider;
  store: E4DStore;
  workerId: string;
}): Promise<E4DProcessResult> {
  const controls = await input.store.readControls();
  if (!controls.sendingEnabled) {
    return { ok: true, skipped: true, code: "sending_disabled" };
  }
  if (
    (controls.fromAddress ?? "").trim().toLowerCase() !== E4D_TEST_FROM_ADDRESS ||
    (controls.verifiedDomain ?? "").trim().toLowerCase() !== E4D_TEST_DOMAIN
  ) {
    return { ok: false, code: "sender_not_configured" };
  }

  const claimed = await input.store.claimAuthorisedJob(input.workerId);
  if (claimed.ok === false) {
    return { ok: false, code: claimed.code };
  }

  const authorised = validateE4DJobSnapshot(claimed.job);
  if (authorised.ok === false) {
    await input.store.markReconcile(claimed.job.jobId, authorised.code);
    return { ok: false, code: authorised.code };
  }

  const eligibility = await input.store.revalidate(claimed.job.jobId);
  if (eligibility.cancelled) {
    return { ok: false, code: "cancelled" };
  }
  if (!eligibility.eligible) {
    await input.store.markReconcile(
      claimed.job.jobId,
      eligibility.skipReason || "ineligible"
    );
    return { ok: false, code: eligibility.skipReason || "ineligible" };
  }

  const message = buildE4DOutboundMessage(claimed.job);
  if (message.to !== E4D_TEST_RECIPIENT || message.attachments?.length) {
    await input.store.markReconcile(claimed.job.jobId, "forbidden_content");
    return { ok: false, code: "forbidden_content" };
  }

  let providerMessageId: string | null = null;
  try {
    const sent = await input.provider.sendSingle(message);
    providerMessageId = sent.providerMessageId;
  } catch (error) {
    const normalized = input.provider.normalizeError(error);
    const code = normalized.ambiguous ? normalized.code : normalized.code || "send_failed";
    await input.store.markReconcile(claimed.job.jobId, code);
    return {
      ok: false,
      code: normalized.ambiguous ? "reconcile" : code,
    };
  }

  try {
    await input.store.markSubmitted(claimed.job.jobId, providerMessageId);
    return {
      ok: true,
      jobId: claimed.job.jobId,
      providerMessageId,
      providerAccepted: true,
      deliveryProven: false,
      status: "submitted",
    };
  } catch {
    await input.store.markReconcile(
      claimed.job.jobId,
      "submit_persist_failed",
      providerMessageId
    );
    return { ok: false, code: "reconcile" };
  }
}

export async function processE4DControlledTest(input: {
  provider: CommunicationsProvider;
  store: E4DStore;
  workerId: string;
  sendingEnabled: boolean;
}): Promise<E4DProcessResult> {
  if (!E4D_CONTROLLED_ACTIVATION_ENABLED || !input.sendingEnabled) {
    return { ok: true, skipped: true, code: "sending_disabled" };
  }
  return executeE4DAuthorisedSend(input);
}
