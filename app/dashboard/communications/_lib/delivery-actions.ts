"use server";

import { revalidatePath } from "next/cache";

import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { isCommunicationRecordId } from "@/app/dashboard/communications/_lib/emailing-navigation";
import { everydaySendPhase, isHistoricalE4DDraft } from "@/lib/communications/e5-send";
import { runCommunicationsQueueWorker } from "@/lib/communications/queue-worker";
import {
  COMMUNICATIONS_SENDING_ENABLED,
} from "@/lib/communications/sending-gate";
import {
  getMembersAdminClient,
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";

const EMAILING_PATH = "/dashboard/communications/emailing";

type QueryResult = {
  data: Record<string, unknown>[] | Record<string, unknown> | null;
  error: { message: string } | null;
};

type FilterBuilder = {
  eq: (column: string, value: string) => FilterBuilder;
  neq: (column: string, value: string) => FilterBuilder;
  order: (
    column: string,
    options: { ascending: boolean }
  ) => FilterBuilder;
  maybeSingle: () => Promise<QueryResult>;
} & PromiseLike<QueryResult>;

type DbClient = {
  from: (table: string) => {
    select: (columns: string) => FilterBuilder;
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

function authClient() {
  return getMembersAuthClient() as unknown as DbClient;
}

function adminClient() {
  return getMembersAdminClient() as unknown as DbClient;
}

function schemaMissing(message: string | undefined) {
  return Boolean(
    message &&
      (/confirm_communication_campaign_send/i.test(message) ||
        /confirm_communication_e4d_campaign_send/i.test(message) ||
        /communication_platform_controls/i.test(message) ||
        /schema cache/i.test(message))
  );
}

export type SentCampaignSummary = {
  id: string;
  subject: string;
  sender: string;
  createdAt: string;
  recipientCount: number;
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  bouncedCount: number;
  status: string;
};

export type SentMessageSummary = {
  id: string;
  recipientName: string;
  recipientEmail: string;
  status: string;
  subject: string;
};

export async function loadDeliveryGate() {
  await requireCommunicationsManager();
  const client = authClient();
  const { data, error } = await client.rpc("get_communication_delivery_controls");
  if (error) {
    return {
      ok: false as const,
      code: schemaMissing(error.message) ? "schema_e4" : "load_failed",
      sendingEnabled: false,
      fromAddress: null,
    };
  }
  const result = (data ?? {}) as Record<string, unknown>;
  let fromAddress: string | null = null;
  if (result.ok === true) {
    const controls = await adminClient()
      .from("communication_platform_controls")
      .select("from_address")
      .eq("id", "true")
      .maybeSingle();
    const row =
      controls.data && !Array.isArray(controls.data) ? controls.data : null;
    fromAddress = row?.from_address ? String(row.from_address) : null;
  }
  return {
    ok: result.ok === true,
    sendingEnabled:
      COMMUNICATIONS_SENDING_ENABLED && result.sending_enabled === true,
    fromAddress,
    code: result.ok === true ? null : String(result.code ?? "load_failed"),
  };
}

async function readCampaignProgress(campaignId: string, clubId: string) {
  const client = authClient();
  const campaign = await client
    .from("communication_campaigns")
    .select("id, status")
    .eq("club_id", clubId)
    .eq("id", campaignId)
    .maybeSingle();
  const messages = await client
    .from("communication_messages")
    .select("status")
    .eq("club_id", clubId)
    .eq("campaign_id", campaignId);
  const rows = Array.isArray(messages.data) ? messages.data : [];
  const campaignRow =
    campaign.data && !Array.isArray(campaign.data) ? campaign.data : null;
  const recipientCount = rows.length;
  const sentCount = rows.filter((row) =>
    ["sent", "delivered", "bounced", "complained"].includes(String(row.status))
  ).length;
  const deliveredCount = rows.filter((row) => row.status === "delivered").length;
  const failedCount = rows.filter((row) => row.status === "failed").length;
  const bouncedCount = rows.filter((row) => row.status === "bounced").length;
  return {
    status: String(campaignRow?.status ?? "queued"),
    phase: everydaySendPhase({
      campaignStatus: String(campaignRow?.status ?? "queued"),
      recipientCount,
      sentCount,
      deliveredCount,
      failedCount,
      bouncedCount,
    }),
    recipientCount,
    sentCount,
    deliveredCount,
    failedCount,
    bouncedCount,
  };
}

export async function recoverEverydayCommunicationsQueue() {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, skipped: true as const, code: "no_club" };
  }
  if (!COMMUNICATIONS_SENDING_ENABLED) {
    return { ok: true as const, skipped: true as const, code: "sending_disabled" };
  }
  try {
    return await runCommunicationsQueueWorker({
      workerId: "communications-recovery-worker",
      maxRounds: 4,
      budgetMs: 30_000,
    });
  } catch {
    return { ok: false as const, code: "queue_failed" };
  }
}

export async function confirmCommunicationSendAction(draftId: string) {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club" };
  }
  if (!COMMUNICATIONS_SENDING_ENABLED) {
    return { ok: false as const, code: "sending_disabled" };
  }
  if (!isCommunicationRecordId(draftId)) {
    return { ok: false as const, code: "invalid" };
  }
  if (isHistoricalE4DDraft(draftId)) {
    return { ok: false as const, code: "already_submitted" };
  }

  const gate = await loadDeliveryGate();
  if (!gate.sendingEnabled) {
    return { ok: false as const, code: gate.code ?? "sending_disabled" };
  }

  const client = authClient();
  const { data, error } = await client.rpc("confirm_communication_campaign_send", {
    p_draft_id: draftId,
  });
  if (error) {
    return {
      ok: false as const,
      code: schemaMissing(error.message) ? "schema_e4" : "save_failed",
    };
  }
  const result = (data ?? {}) as Record<string, unknown>;
  if (result.ok !== true) {
    return { ok: false as const, code: String(result.code ?? "save_failed") };
  }

  const campaignId = String(result.campaign_id ?? "");
  // Confirm means the campaign is accepted for processing. Provider acceptance
  // and delivery are separate later states. A worker failure must not undo the queue.
  try {
    await runCommunicationsQueueWorker({
      workerId: "confirm-communications-worker",
      maxRounds: 4,
      budgetMs: 30_000,
    });
  } catch {
    // Queued jobs stay durable for cron and later recovery.
  }

  const progress = campaignId
    ? await readCampaignProgress(campaignId, access.clubId)
    : null;
  revalidatePath(EMAILING_PATH);
  return {
    ok: true as const,
    campaignId,
    queued: Number(result.queued ?? 0),
    phase: progress?.phase ?? "queued",
    campaignStatus: progress?.status ?? "queued",
    sentCount: progress?.sentCount ?? 0,
    deliveredCount: progress?.deliveredCount ?? 0,
    failedCount: progress?.failedCount ?? 0,
  };
}

export async function listSentCampaigns() {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club", campaigns: [] as SentCampaignSummary[] };
  }

  const client = authClient();
  const campaigns = await client
    .from("communication_campaigns")
    .select("id, status, created_at, queued_at, initiated_by")
    .eq("club_id", access.clubId)
    .neq("status", "draft")
    .order("created_at", { ascending: false });

  if (campaigns.error) {
    return {
      ok: false as const,
      code: schemaMissing(campaigns.error.message) ? "schema_e4" : "load_failed",
      campaigns: [] as SentCampaignSummary[],
    };
  }

  const rows = (campaigns.data ?? []) as Record<string, unknown>[];
  const summaries: SentCampaignSummary[] = [];

  for (const campaign of rows) {
    const campaignId = String(campaign.id);
    const messages = await client
      .from("communication_messages")
      .select(
        "id, status, snapshot_subject, from_display_name, from_address, created_at"
      )
      .eq("club_id", access.clubId)
      .eq("campaign_id", campaignId);

    if (messages.error) {
      return {
        ok: false as const,
        code: schemaMissing(messages.error.message) ? "schema_e4" : "load_failed",
        campaigns: [] as SentCampaignSummary[],
      };
    }

    const messageRows = (messages.data ?? []) as Record<string, unknown>[];
    summaries.push({
      id: campaignId,
      subject: String(messageRows[0]?.snapshot_subject ?? ""),
      sender: String(
        messageRows[0]?.from_display_name ?? messageRows[0]?.from_address ?? ""
      ),
      createdAt: String(campaign.queued_at ?? campaign.created_at ?? ""),
      recipientCount: messageRows.length,
      sentCount: messageRows.filter((row) =>
        ["sent", "delivered", "bounced", "complained"].includes(String(row.status))
      ).length,
      deliveredCount: messageRows.filter((row) => row.status === "delivered").length,
      failedCount: messageRows.filter((row) => row.status === "failed").length,
      bouncedCount: messageRows.filter((row) => row.status === "bounced").length,
      status: String(campaign.status ?? ""),
    });
  }

  return { ok: true as const, campaigns: summaries };
}

export async function getSentCampaign(campaignId: string) {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club" };
  }
  if (!isCommunicationRecordId(campaignId)) {
    return { ok: false as const, code: "not_found" };
  }

  const client = authClient();
  const campaign = await client
    .from("communication_campaigns")
    .select("id, status, created_at, queued_at, category, reply_mode")
    .eq("club_id", access.clubId)
    .eq("id", campaignId)
    .maybeSingle();

  if (campaign.error || !campaign.data || Array.isArray(campaign.data)) {
    return { ok: false as const, code: "not_found" };
  }

  const messages = await client
    .from("communication_messages")
    .select(
      "id, status, snapshot_subject, snapshot_html, snapshot_text, from_display_name, from_address, reply_to_email, recipient_email, recipient_name, provider, provider_message_id, created_at, submitted_at, sent_at, delivered_at"
    )
    .eq("club_id", access.clubId)
    .eq("campaign_id", campaignId)
    .order("created_at", { ascending: true });

  if (messages.error) {
    return { ok: false as const, code: "load_failed" };
  }

  return {
    ok: true as const,
    campaign: campaign.data as Record<string, unknown>,
    messages: ((messages.data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      recipientName: String(row.recipient_name ?? ""),
      recipientEmail: String(row.recipient_email ?? ""),
      status: String(row.status ?? ""),
      subject: String(row.snapshot_subject ?? ""),
      html: String(row.snapshot_html ?? ""),
      text: String(row.snapshot_text ?? ""),
      fromDisplayName: String(row.from_display_name ?? ""),
      fromAddress: String(row.from_address ?? ""),
      replyTo: row.reply_to_email ? String(row.reply_to_email) : null,
      provider: String(row.provider ?? "resend"),
      providerMessageId: row.provider_message_id
        ? String(row.provider_message_id)
        : null,
      createdAt: String(row.created_at ?? ""),
      submittedAt: row.submitted_at ? String(row.submitted_at) : null,
      sentAt: row.sent_at ? String(row.sent_at) : null,
      deliveredAt: row.delivered_at ? String(row.delivered_at) : null,
    })),
  };
}

export async function getSentMessageEvents(messageId: string) {
  const access = await requireCommunicationsManager();
  if (!access.clubId || !isCommunicationRecordId(messageId)) {
    return { ok: false as const, code: "not_found", events: [] };
  }

  const client = authClient();
  const message = await client
    .from("communication_messages")
    .select("id")
    .eq("club_id", access.clubId)
    .eq("id", messageId)
    .maybeSingle();
  if (message.error || !message.data) {
    return { ok: false as const, code: "not_found", events: [] };
  }

  const events = await client
    .from("communication_delivery_events")
    .select("id, event_type, occurred_at, provider_event_id")
    .eq("club_id", access.clubId)
    .eq("message_id", messageId)
    .order("occurred_at", { ascending: true });

  const attachments = await adminClient()
    .from("communication_attachments")
    .select("id, file_name, mime_type, byte_size")
    .eq("club_id", access.clubId)
    .eq("message_id", messageId);

  return {
    ok: true as const,
    events: ((events.data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      eventType: String(row.event_type ?? ""),
      occurredAt: String(row.occurred_at ?? ""),
    })),
    attachments: ((attachments.data ?? []) as Record<string, unknown>[]).map(
      (row) => ({
        id: String(row.id),
        fileName: String(row.file_name ?? ""),
        mimeType: String(row.mime_type ?? ""),
        byteSize: Number(row.byte_size ?? 0),
      })
    ),
  };
}

export type { QueryResult };
