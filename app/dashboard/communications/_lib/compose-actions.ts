"use server";

import { revalidatePath } from "next/cache";

import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import {
  getCommunicationDraft,
  getCommunicationTemplate,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import {
  personalizationValuesForRecipient,
  renderRecipientPlaceholders,
} from "@/app/dashboard/communications/_lib/personalization";
import {
  emptyRecipientSelection,
  parseRecipientSelection,
  RECIPIENT_SEARCH_LIMIT,
  resolveCommunicationRecipients,
  selectionContainsClientEmails,
  type RecipientDirectory,
  type RecipientPreview,
  type RecipientSelection,
} from "@/app/dashboard/communications/_lib/recipients";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";
import {
  isCommunicationCategory,
  validateCommunicationContent,
  type CommunicationCategory,
} from "@/app/dashboard/communications/_lib/validation";
import {
  getMembersAdminClient,
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import { toQuotedIlikeContains } from "@/app/dashboard/members/_lib/member-search";

const EMAILING_PATH = "/dashboard/communications/emailing";

export type RecipientSearchHit = {
  id: string;
  kind: "member" | "parent" | "coach" | "group" | "program";
  label: string;
  detail: string | null;
};

export type ComposeDraftRecord = {
  id: string;
  templateId: string | null;
  category: CommunicationCategory;
  replyMode: "no_reply" | "reply_enabled";
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
  recipientSelection: RecipientSelection;
  updatedAt: string;
};

type QueryResult = {
  data: Record<string, unknown>[] | Record<string, unknown> | null;
  error: { message: string } | null;
};

type FilterBuilder = {
  eq: (column: string, value: string | number | boolean) => FilterBuilder;
  in: (column: string, values: Array<string | number>) => FilterBuilder;
  or: (filters: string) => FilterBuilder;
  ilike: (column: string, pattern: string) => FilterBuilder;
  order: (column: string, options: { ascending: boolean }) => FilterBuilder;
  limit: (count: number) => Promise<QueryResult>;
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

function admin() {
  return getMembersAdminClient() as unknown as DbClient;
}

function authClient() {
  return getMembersAuthClient() as unknown as DbClient;
}

function schemaMissing(message: string | undefined) {
  return Boolean(
    message &&
      (/update_communication_compose/i.test(message) ||
        /prepare_communication_campaign/i.test(message) ||
        /schema cache/i.test(message))
  );
}

async function rpc(fn: string, args?: Record<string, unknown>) {
  const client = authClient();
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    return {
      ok: false as const,
      code: schemaMissing(error.message) ? "schema_e3" : "save_failed",
    };
  }
  const result = (data ?? {}) as Record<string, unknown>;
  if (result.ok !== true) {
    return { ok: false as const, code: String(result.code ?? "save_failed") };
  }
  return { ok: true as const, result };
}

function asReplyMode(value: unknown): "no_reply" | "reply_enabled" {
  return value === "no_reply" ? "no_reply" : "reply_enabled";
}

function rows(data: QueryResult["data"]) {
  if (!data) return [] as Record<string, unknown>[];
  return Array.isArray(data) ? data : [data];
}

export async function getComposeDraft(draftId: string) {
  await requireCommunicationsManager();
  const client = authClient();
  const query = await client
    .from("communication_drafts")
    .select(
      "id, template_id, category, reply_mode, subject, html_body, branding_enabled, recipient_selection, updated_at"
    )
    .eq("id", draftId)
    .maybeSingle();

  if (query.error || !query.data) {
    const fallback = await getCommunicationDraft(draftId);
    if (!fallback.ok) {
      return { ok: false as const, code: "not_found" };
    }
    return {
      ok: true as const,
      draft: {
        id: fallback.draft.id,
        templateId: fallback.draft.templateId,
        category: fallback.draft.category,
        replyMode: "reply_enabled" as const,
        subject: fallback.draft.subject,
        htmlBody: fallback.draft.htmlBody,
        brandingEnabled: fallback.draft.brandingEnabled,
        recipientSelection: emptyRecipientSelection(),
        updatedAt: fallback.draft.updatedAt,
      },
    };
  }

  const row = query.data as Record<string, unknown>;
  if (Array.isArray(query.data)) {
    return { ok: false as const, code: "not_found" };
  }
  return {
    ok: true as const,
    draft: {
      id: String(row.id),
      templateId: row.template_id ? String(row.template_id) : null,
      category: isCommunicationCategory(String(row.category))
        ? (row.category as CommunicationCategory)
        : "operational",
      replyMode: asReplyMode(row.reply_mode),
      subject: String(row.subject ?? ""),
      htmlBody: sanitizeCommunicationHtml(String(row.html_body ?? "")),
      brandingEnabled: row.branding_enabled !== false,
      recipientSelection: parseRecipientSelection(row.recipient_selection),
      updatedAt: String(row.updated_at ?? ""),
    } satisfies ComposeDraftRecord,
  };
}

export async function searchCommunicationRecipients(input: {
  kind: RecipientSearchHit["kind"];
  query: string;
}) {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club", hits: [] as RecipientSearchHit[] };
  }

  const needle = input.query.trim().slice(0, 80);
  const supabase = admin();
  const clubId = access.clubId;

  if (input.kind === "member") {
    let query = supabase
      .from("members")
      .select("id, first_name, last_name, email, active")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true });
    if (needle) {
      const pattern = toQuotedIlikeContains(needle);
      query = query.or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern}`
      );
    }
    const { data, error } = await query.limit(RECIPIENT_SEARCH_LIMIT);
    if (error) return { ok: false as const, code: "load_failed", hits: [] };
    return {
      ok: true as const,
      hits: ((data as Record<string, unknown>[] | null) ?? []).map((row) => ({
        id: String(row.id),
        kind: "member" as const,
        label: `${row.first_name} ${row.last_name}`.trim(),
        detail: row.active ? String(row.email ?? "") : "Inactive",
      })),
    };
  }

  if (input.kind === "parent") {
    let query = supabase
      .from("parents")
      .select("id, first_name, last_name, email")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true });
    if (needle) {
      const pattern = toQuotedIlikeContains(needle);
      query = query.or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern}`
      );
    }
    const { data, error } = await query.limit(RECIPIENT_SEARCH_LIMIT);
    if (error) return { ok: false as const, code: "load_failed", hits: [] };
    return {
      ok: true as const,
      hits: ((data as Record<string, unknown>[] | null) ?? []).map((row) => ({
        id: String(row.id),
        kind: "parent" as const,
        label: `${row.first_name} ${row.last_name}`.trim(),
        detail: row.email ? String(row.email) : null,
      })),
    };
  }

  if (input.kind === "coach") {
    let query = supabase
      .from("coaches")
      .select("id, first_name, last_name, email, active")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true });
    if (needle) {
      const pattern = toQuotedIlikeContains(needle);
      query = query.or(
        `first_name.ilike.${pattern},last_name.ilike.${pattern}`
      );
    }
    const { data, error } = await query.limit(RECIPIENT_SEARCH_LIMIT);
    if (error) return { ok: false as const, code: "load_failed", hits: [] };
    return {
      ok: true as const,
      hits: ((data as Record<string, unknown>[] | null) ?? []).map((row) => ({
        id: String(row.id),
        kind: "coach" as const,
        label: `${row.first_name} ${row.last_name}`.trim(),
        detail: row.email ? String(row.email) : null,
      })),
    };
  }

  if (input.kind === "group") {
    let query = supabase
      .from("groups")
      .select("id, name, program_id")
      .eq("club_id", clubId)
      .order("name", { ascending: true });
    if (needle) {
      query = query.ilike("name", `%${needle.replace(/[%_]/g, "")}%`);
    }
    const { data, error } = await query.limit(RECIPIENT_SEARCH_LIMIT);
    if (error) return { ok: false as const, code: "load_failed", hits: [] };
    return {
      ok: true as const,
      hits: rows(data).map((row) => ({
        id: String(row.id),
        kind: "group" as const,
        label: String(row.name),
        detail: null,
      })),
    };
  }

  let query = supabase
    .from("programs")
    .select("id, name")
    .eq("club_id", clubId)
    .order("name", { ascending: true });
  if (needle) {
    query = query.ilike("name", `%${needle.replace(/[%_]/g, "")}%`);
  }
  const { data, error } = await query.limit(RECIPIENT_SEARCH_LIMIT);
  if (error) return { ok: false as const, code: "load_failed", hits: [] };
  return {
    ok: true as const,
    hits: rows(data).map((row) => ({
      id: String(row.id),
      kind: "program" as const,
      label: String(row.name),
      detail: null,
    })),
  };
}

async function loadDirectory(
  clubId: string,
  selection: RecipientSelection
): Promise<RecipientDirectory> {
  const supabase = admin();
  const [groups, programs, preferences, suppressions] = await Promise.all([
    supabase.from("groups").select("id, club_id, program_id, name").eq("club_id", clubId),
    supabase.from("programs").select("id, club_id, name").eq("club_id", clubId),
    supabase
      .from("communication_preferences")
      .select(
        "email_normalized, operational_allowed, financial_allowed, marketing_allowed"
      )
      .eq("club_id", clubId),
    supabase
      .from("communication_suppressions")
      .select("email_normalized, reason, category")
      .eq("club_id", clubId),
  ]);

  const clubGroups = rows(groups.data);
  const selectedGroupIds = new Set(selection.groupIds);
  for (const group of clubGroups) {
    if (selection.programIds.includes(String(group.program_id))) {
      selectedGroupIds.add(String(group.id));
    }
  }

  const memberships =
    selectedGroupIds.size > 0
      ? await supabase
          .from("members_groups")
          .select("member_id, group_id")
          .in("group_id", Array.from(selectedGroupIds))
      : { data: [] as Array<Record<string, unknown>> };

  const memberIds = new Set(selection.memberIds);
  for (const row of rows(memberships.data)) {
    memberIds.add(Number(row.member_id));
  }

  const members =
    memberIds.size > 0
      ? await supabase
          .from("members")
          .select("id, club_id, first_name, last_name, email, active")
          .eq("club_id", clubId)
          .in("id", Array.from(memberIds))
      : { data: [] as Array<Record<string, unknown>> };

  const guardians =
    memberIds.size > 0
      ? await supabase
          .from("members_parents")
          .select("member_id, parent_id")
          .in("member_id", Array.from(memberIds))
      : { data: [] as Array<Record<string, unknown>> };

  const parentIds = new Set(selection.parentIds);
  if (selection.includeLinkedGuardians) {
    for (const row of rows(guardians.data)) {
      parentIds.add(Number(row.parent_id));
    }
  }

  const parents =
    parentIds.size > 0
      ? await supabase
          .from("parents")
          .select("id, club_id, first_name, last_name, email")
          .eq("club_id", clubId)
          .in("id", Array.from(parentIds))
      : { data: [] as Array<Record<string, unknown>> };

  const coaches =
    selection.coachIds.length > 0
      ? await supabase
          .from("coaches")
          .select("id, club_id, first_name, last_name, email, active")
          .eq("club_id", clubId)
          .in("id", selection.coachIds)
      : { data: [] as Array<Record<string, unknown>> };

  const clubGroupIds = new Set(clubGroups.map((row) => String(row.id)));
  const clubMemberIds = new Set(rows(members.data).map((row) => Number(row.id)));
  const clubParentIds = new Set(rows(parents.data).map((row) => Number(row.id)));

  return {
    clubId,
    members: rows(members.data).map((row) => ({
      id: Number(row.id),
      clubId: String(row.club_id),
      firstName: String(row.first_name ?? ""),
      lastName: String(row.last_name ?? ""),
      email: row.email ? String(row.email) : null,
      active: row.active !== false,
    })),
    parents: rows(parents.data).map((row) => ({
      id: Number(row.id),
      clubId: String(row.club_id),
      firstName: String(row.first_name ?? ""),
      lastName: String(row.last_name ?? ""),
      email: row.email ? String(row.email) : null,
    })),
    coaches: rows(coaches.data).map((row) => ({
      id: String(row.id),
      clubId: String(row.club_id),
      firstName: String(row.first_name ?? ""),
      lastName: String(row.last_name ?? ""),
      email: row.email ? String(row.email) : null,
      active: row.active !== false,
    })),
    groups: rows(groups.data).map((row) => ({
      id: String(row.id),
      clubId: String(row.club_id),
      programId: String(row.program_id),
      name: String(row.name ?? ""),
    })),
    programs: rows(programs.data).map((row) => ({
      id: String(row.id),
      clubId: String(row.club_id),
      name: String(row.name ?? ""),
    })),
    memberships: rows(memberships.data)
      .filter(
        (row) =>
          clubMemberIds.has(Number(row.member_id)) &&
          clubGroupIds.has(String(row.group_id))
      )
      .map((row) => ({
        memberId: Number(row.member_id),
        groupId: String(row.group_id),
      })),
    guardians: rows(guardians.data)
      .filter(
        (row) =>
          clubMemberIds.has(Number(row.member_id)) &&
          clubParentIds.has(Number(row.parent_id))
      )
      .map((row) => ({
        memberId: Number(row.member_id),
        parentId: Number(row.parent_id),
      })),
    preferences: rows(preferences.data).map((row) => ({
      emailNormalized: String(row.email_normalized),
      operationalAllowed: row.operational_allowed !== false,
      financialAllowed: row.financial_allowed !== false,
      marketingAllowed: row.marketing_allowed === true,
    })),
    suppressions: rows(suppressions.data).map((row) => ({
      emailNormalized: String(row.email_normalized),
      reason: row.reason as RecipientDirectory["suppressions"][number]["reason"],
      category:
        row.category === "financial" ||
        row.category === "marketing" ||
        row.category === "operational"
          ? row.category
          : null,
    })),
  };
}

export async function loadSelectedRecipientLabels(selectionInput: unknown) {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club", hits: [] as RecipientSearchHit[] };
  }
  const selection = parseRecipientSelection(selectionInput);
  const supabase = admin();
  const hits: RecipientSearchHit[] = [];

  if (selection.memberIds.length > 0) {
    const { data } = await supabase
      .from("members")
      .select("id, first_name, last_name")
      .eq("club_id", access.clubId)
      .in("id", selection.memberIds);
    for (const row of rows(data)) {
      hits.push({
        id: String(row.id),
        kind: "member",
        label: `${row.first_name} ${row.last_name}`.trim(),
        detail: null,
      });
    }
  }
  if (selection.parentIds.length > 0) {
    const { data } = await supabase
      .from("parents")
      .select("id, first_name, last_name")
      .eq("club_id", access.clubId)
      .in("id", selection.parentIds);
    for (const row of rows(data)) {
      hits.push({
        id: String(row.id),
        kind: "parent",
        label: `${row.first_name} ${row.last_name}`.trim(),
        detail: null,
      });
    }
  }
  if (selection.coachIds.length > 0) {
    const { data } = await supabase
      .from("coaches")
      .select("id, first_name, last_name")
      .eq("club_id", access.clubId)
      .in("id", selection.coachIds);
    for (const row of rows(data)) {
      hits.push({
        id: String(row.id),
        kind: "coach",
        label: `${row.first_name} ${row.last_name}`.trim(),
        detail: null,
      });
    }
  }
  if (selection.groupIds.length > 0) {
    const { data } = await supabase
      .from("groups")
      .select("id, name")
      .eq("club_id", access.clubId)
      .in("id", selection.groupIds);
    for (const row of rows(data)) {
      hits.push({
        id: String(row.id),
        kind: "group",
        label: String(row.name),
        detail: null,
      });
    }
  }
  if (selection.programIds.length > 0) {
    const { data } = await supabase
      .from("programs")
      .select("id, name")
      .eq("club_id", access.clubId)
      .in("id", selection.programIds);
    for (const row of rows(data)) {
      hits.push({
        id: String(row.id),
        kind: "program",
        label: String(row.name),
        detail: null,
      });
    }
  }

  return { ok: true as const, hits };
}

export async function previewCommunicationRecipients(input: {
  category: string;
  replyMode: string;
  selection: unknown;
}) {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club" };
  }
  if (!isCommunicationCategory(input.category)) {
    return { ok: false as const, code: "invalid_category" };
  }
  if (selectionContainsClientEmails(input.selection)) {
    return { ok: false as const, code: "invalid_selection" };
  }

  const selection = parseRecipientSelection(input.selection);
  const directory = await loadDirectory(access.clubId, selection);
  const resolved = resolveCommunicationRecipients({
    clubId: access.clubId,
    category: input.category,
    replyMode: asReplyMode(input.replyMode),
    selection,
    directory,
  });
  if (!resolved.ok) {
    return resolved;
  }
  return { ok: true as const, preview: resolved.preview };
}

export async function previewCommunicationPersonalization(input: {
  subject: string;
  htmlBody: string;
  recipientKey: string;
  category: string;
  replyMode: string;
  selection: unknown;
}) {
  const preview = await previewCommunicationRecipients(input);
  if (!preview.ok) return preview;
  const branding = await loadCommunicationBranding();
  if (!branding.ok) return branding;

  const recipient = preview.preview.recipients.find(
    (row) => row.key === input.recipientKey
  );
  if (!recipient) {
    return { ok: false as const, code: "not_found" };
  }

  const values = personalizationValuesForRecipient(
    recipient,
    branding.branding.clubName
  );
  return {
    ok: true as const,
    preview: {
      subject: renderRecipientPlaceholders(input.subject, values),
      htmlBody: sanitizeCommunicationHtml(
        renderRecipientPlaceholders(input.htmlBody, values)
      ),
      values,
      recipient,
    },
  };
}

export async function saveCommunicationComposeAction(input: {
  draftId?: string | null;
  templateId?: string | null;
  category: string;
  replyMode: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
  selection: unknown;
}) {
  await requireCommunicationsManager();
  if (selectionContainsClientEmails(input.selection)) {
    return { ok: false as const, code: "invalid_selection" };
  }

  const validated = validateCommunicationContent({
    category: input.category,
    subject: input.subject,
    htmlBody: input.htmlBody,
    brandingEnabled: input.brandingEnabled,
    requireName: false,
    requireSubject: false,
  });
  if (!validated.ok) return validated;

  const selection = parseRecipientSelection(input.selection);
  const replyMode = asReplyMode(input.replyMode);

  if (input.templateId) {
    const template = await getCommunicationTemplate(input.templateId);
    if (!template.ok) {
      return { ok: false as const, code: "not_found" };
    }
  }

  let draftId = input.draftId ?? null;
  if (!draftId) {
    const created = await rpc("create_communication_draft", {
      p_category: validated.value.category,
      p_reply_mode: replyMode,
      p_subject: validated.value.subject,
      p_html_body: validated.value.htmlBody,
      p_text_body: validated.value.textBody,
      p_template_id: input.templateId ?? null,
    });
    if (!created.ok || typeof created.result.draft_id !== "string") {
      return { ok: false as const, code: created.ok ? "save_failed" : created.code };
    }
    draftId = created.result.draft_id;
  }

  const updated = await rpc("update_communication_compose", {
    p_draft_id: draftId,
    p_category: validated.value.category,
    p_reply_mode: replyMode,
    p_subject: validated.value.subject,
    p_html_body: validated.value.htmlBody,
    p_text_body: validated.value.textBody,
    p_branding_enabled: validated.value.brandingEnabled,
    p_recipient_selection: selection,
  });
  if (!updated.ok) {
    return updated;
  }

  revalidatePath(EMAILING_PATH);
  return { ok: true as const, draftId };
}

export async function prepareCommunicationCampaignAction(draftId: string) {
  await requireCommunicationsManager();
  const prepared = await rpc("prepare_communication_campaign", {
    p_draft_id: draftId,
  });
  if (!prepared.ok) return prepared;
  revalidatePath(EMAILING_PATH);
  return {
    ok: true as const,
    campaignId: String(prepared.result.campaign_id ?? ""),
    status: "draft" as const,
  };
}

export async function loadComposeReplyReadiness() {
  await requireCommunicationsManager();
  const client = authClient();
  const settings = await client.rpc("get_communication_sender_settings");
  const data =
    !settings.error && settings.data && typeof settings.data === "object"
      ? (settings.data as Record<string, unknown>)
      : null;
  return {
    ok: true as const,
    replyReady: data?.reply_ready === true,
    replyToConfirmed: data?.reply_to_confirmed === true,
    replyToEmail:
      typeof data?.reply_to_email === "string" ? data.reply_to_email : null,
  };
}

export type { RecipientPreview };
