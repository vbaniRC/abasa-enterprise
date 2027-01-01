"use server";

import { revalidatePath } from "next/cache";

import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import {
  getCommunicationTemplate,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import {
  personalizationValuesForRecipient,
  renderRecipientPlaceholders,
} from "@/app/dashboard/communications/_lib/personalization";
import {
  parseRecipientSelection,
  RECIPIENT_SEARCH_LIMIT,
  resolveCommunicationRecipients,
  resolvePersonalizationParent,
  selectionContainsClientEmails,
  type RecipientDirectory,
  type RecipientPreview,
  type RecipientSelection,
} from "@/app/dashboard/communications/_lib/recipients";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";
import { buildCommunicationBrandingFooter } from "@/lib/communications/branding";
import {
  isCommunicationCategory,
  validateCommunicationContent,
  type CommunicationCategory,
} from "@/app/dashboard/communications/_lib/validation";
import {
  buildPrepareExceptionDiagnostic,
  buildPrepareResultDiagnostic,
  buildPrepareRpcDiagnostic,
  buildPrepareThrowDiagnostic,
  serializePrepareDiagnostic,
} from "@/app/dashboard/communications/_lib/prepare-diagnostic";
import {
  getMembersAdminClient,
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import { toQuotedIlikeContains } from "@/app/dashboard/members/_lib/member-search";

const EMAILING_PATH = "/dashboard/communications/emailing";
const PAGE_SIZE = 500;
const IN_CHUNK = 100;
const MAX_PAGES = 40;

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
  range: (from: number, to: number) => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
} & PromiseLike<QueryResult>;

type DbClient = {
  from: (table: string) => {
    select: (columns: string) => FilterBuilder;
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{
    data: unknown;
    error: { message: string; code?: string | null } | null;
  }>;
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

function chunks<T>(values: T[], size: number) {
  const groups: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    groups.push(values.slice(index, index + size));
  }
  return groups;
}

async function loadPaged(
  run: (from: number, to: number) => Promise<QueryResult>
) {
  const collected: Record<string, unknown>[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) return null;
    const pageRows = rows(data);
    collected.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) return collected;
  }
  return null;
}

async function loadByIds(
  ids: Array<string | number>,
  run: (
    chunk: Array<string | number>,
    from: number,
    to: number
  ) => Promise<QueryResult>
) {
  const collected: Record<string, unknown>[] = [];
  for (const chunk of chunks(ids, IN_CHUNK)) {
    const page = await loadPaged((from, to) => run(chunk, from, to));
    if (!page) return null;
    collected.push(...page);
  }
  return collected;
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

  if (query.error) {
    return {
      ok: false as const,
      code: schemaMissing(query.error.message) ? "schema_e3" : "load_failed",
    };
  }
  if (!query.data) {
    return { ok: false as const, code: "not_found" };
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
): Promise<RecipientDirectory | null> {
  const supabase = admin();
  const [clubGroups, clubPrograms, preferences, suppressions] = await Promise.all([
    loadPaged((from, to) =>
      supabase
        .from("groups")
        .select("id, club_id, program_id, name")
        .eq("club_id", clubId)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    loadPaged((from, to) =>
      supabase
        .from("programs")
        .select("id, club_id, name")
        .eq("club_id", clubId)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    loadPaged((from, to) =>
      supabase
        .from("communication_preferences")
        .select(
          "id, email_normalized, operational_allowed, financial_allowed, marketing_allowed"
        )
        .eq("club_id", clubId)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    loadPaged((from, to) =>
      supabase
        .from("communication_suppressions")
        .select("id, email_normalized, reason, category")
        .eq("club_id", clubId)
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

  if (!clubGroups || !clubPrograms || !preferences || !suppressions) {
    return null;
  }

  const selectedGroupIds = new Set(selection.groupIds);
  for (const group of clubGroups) {
    if (selection.programIds.includes(String(group.program_id))) {
      selectedGroupIds.add(String(group.id));
    }
  }

  const memberships =
    selectedGroupIds.size > 0
      ? await loadByIds(Array.from(selectedGroupIds), (chunk, from, to) =>
          supabase
            .from("members_groups")
            .select("member_id, group_id")
            .in("group_id", chunk)
            .order("member_id", { ascending: true })
            .order("group_id", { ascending: true })
            .range(from, to)
        )
      : [];
  if (!memberships) return null;

  const audienceMemberIds = new Set(selection.memberIds);
  for (const row of memberships) {
    audienceMemberIds.add(Number(row.member_id));
  }

  const selectedParentLinks =
    selection.parentIds.length > 0
      ? await loadByIds(selection.parentIds, (chunk, from, to) =>
          supabase
            .from("members_parents")
            .select("member_id, parent_id")
            .in("parent_id", chunk)
            .order("member_id", { ascending: true })
            .order("parent_id", { ascending: true })
            .range(from, to)
        )
      : [];
  if (!selectedParentLinks) return null;

  const memberIds = new Set(audienceMemberIds);
  for (const row of selectedParentLinks) {
    memberIds.add(Number(row.member_id));
  }

  const members =
    memberIds.size > 0
      ? await loadByIds(Array.from(memberIds), (chunk, from, to) =>
          supabase
            .from("members")
            .select("id, club_id, first_name, last_name, email, active")
            .eq("club_id", clubId)
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to)
        )
      : [];
  if (!members) return null;

  const clubMemberIds = new Set(members.map((row) => Number(row.id)));
  const audienceIds = Array.from(audienceMemberIds).filter((id) =>
    clubMemberIds.has(id)
  );
  const memberGuardianLinks =
    audienceIds.length > 0
      ? await loadByIds(audienceIds, (chunk, from, to) =>
          supabase
            .from("members_parents")
            .select("member_id, parent_id")
            .in("member_id", chunk)
            .order("member_id", { ascending: true })
            .order("parent_id", { ascending: true })
            .range(from, to)
        )
      : [];
  if (!memberGuardianLinks) return null;

  const guardianRows = [...memberGuardianLinks, ...selectedParentLinks];
  const parentIds = new Set(selection.parentIds);
  if (selection.includeLinkedGuardians) {
    for (const row of memberGuardianLinks) {
      parentIds.add(Number(row.parent_id));
    }
  }

  const parentsToLoad = new Set(parentIds);
  if (selection.memberIds.length === 1) {
    for (const row of memberGuardianLinks) {
      if (selection.memberIds.includes(Number(row.member_id))) {
        parentsToLoad.add(Number(row.parent_id));
      }
    }
  }
  if (selection.personalizationParentId) {
    parentsToLoad.add(selection.personalizationParentId);
  }

  const parents =
    parentsToLoad.size > 0
      ? await loadByIds(Array.from(parentsToLoad), (chunk, from, to) =>
          supabase
            .from("parents")
            .select("id, club_id, first_name, last_name, email")
            .eq("club_id", clubId)
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to)
        )
      : [];
  if (!parents) return null;

  const coaches =
    selection.coachIds.length > 0
      ? await loadByIds(selection.coachIds, (chunk, from, to) =>
          supabase
            .from("coaches")
            .select("id, club_id, first_name, last_name, email, active")
            .eq("club_id", clubId)
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to)
        )
      : [];
  if (!coaches) return null;

  const clubGroupIds = new Set(clubGroups.map((row) => String(row.id)));
  const clubParentIds = new Set(parents.map((row) => Number(row.id)));

  return {
    clubId,
    members: members.map((row) => ({
      id: Number(row.id),
      clubId: String(row.club_id),
      firstName: String(row.first_name ?? ""),
      lastName: String(row.last_name ?? ""),
      email: row.email ? String(row.email) : null,
      active: row.active !== false,
    })),
    parents: parents.map((row) => ({
      id: Number(row.id),
      clubId: String(row.club_id),
      firstName: String(row.first_name ?? ""),
      lastName: String(row.last_name ?? ""),
      email: row.email ? String(row.email) : null,
    })),
    coaches: coaches.map((row) => ({
      id: String(row.id),
      clubId: String(row.club_id),
      firstName: String(row.first_name ?? ""),
      lastName: String(row.last_name ?? ""),
      email: row.email ? String(row.email) : null,
      active: row.active !== false,
    })),
    groups: clubGroups.map((row) => ({
      id: String(row.id),
      clubId: String(row.club_id),
      programId: String(row.program_id),
      name: String(row.name ?? ""),
    })),
    programs: clubPrograms.map((row) => ({
      id: String(row.id),
      clubId: String(row.club_id),
      name: String(row.name ?? ""),
    })),
    memberships: memberships
      .filter(
        (row) =>
          clubMemberIds.has(Number(row.member_id)) &&
          clubGroupIds.has(String(row.group_id))
      )
      .map((row) => ({
        memberId: Number(row.member_id),
        groupId: String(row.group_id),
      })),
    guardians: guardianRows
      .filter(
        (row) =>
          clubMemberIds.has(Number(row.member_id)) &&
          clubParentIds.has(Number(row.parent_id))
      )
      .map((row) => ({
        memberId: Number(row.member_id),
        parentId: Number(row.parent_id),
      })),
    preferences: preferences.map((row) => ({
      emailNormalized: String(row.email_normalized),
      operationalAllowed: row.operational_allowed !== false,
      financialAllowed: row.financial_allowed !== false,
      marketingAllowed: row.marketing_allowed === true,
    })),
    suppressions: suppressions.map((row) => ({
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
  if (!directory) {
    return { ok: false as const, code: "load_failed" };
  }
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

async function validatePersonalizationParent(
  clubId: string,
  selection: RecipientSelection
) {
  if (selection.personalizationParentId == null) {
    return { ok: true as const };
  }
  const directory = await loadDirectory(clubId, selection);
  if (!directory) {
    return { ok: false as const, code: "load_failed" };
  }
  const resolved = resolvePersonalizationParent(selection, directory);
  if (!resolved.ok) return resolved;
  return { ok: true as const };
}

export async function previewCommunicationPersonalization(input: {
  subject: string;
  htmlBody: string;
  recipientKey: string;
  category: string;
  replyMode: string;
  selection: unknown;
  brandingEnabled?: boolean;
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
  const footer = buildCommunicationBrandingFooter({
    displayName: branding.branding.displayName,
    officialEmail: branding.branding.officialEmail,
    logoUrl: branding.branding.logoUrl,
    brandingEnabled:
      input.brandingEnabled !== false && branding.branding.brandingEnabled,
  });
  return {
    ok: true as const,
    preview: {
      subject: renderRecipientPlaceholders(input.subject, values),
      htmlBody: `${sanitizeCommunicationHtml(
        renderRecipientPlaceholders(input.htmlBody, values)
      )}${footer.html}`,
      textBody: footer.text,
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
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club" };
  }
  const personalization = await validatePersonalizationParent(access.clubId, selection);
  if (!personalization.ok) return personalization;

  if (input.templateId) {
    const template = await getCommunicationTemplate(input.templateId);
    if (!template.ok) {
      return { ok: false as const, code: template.code };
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
    return { ...updated, draftId };
  }

  revalidatePath(EMAILING_PATH);
  return { ok: true as const, draftId };
}

function logPrepareDiagnostic(payload: string) {
  console.error(payload);
}

export async function prepareCommunicationCampaignAction(draftId: string) {
  await requireCommunicationsManager();
  const correlationId = crypto.randomUUID();
  try {
    const client = authClient();
    const { data, error } = await client.rpc("prepare_communication_campaign", {
      p_draft_id: draftId,
    });
    if (error) {
      logPrepareDiagnostic(
        serializePrepareDiagnostic(
          buildPrepareRpcDiagnostic({
            correlationId,
            draftId,
            sqlstate: error.code,
            message: error.message,
          })
        )
      );
      return {
        ok: false as const,
        code: schemaMissing(error.message) ? "schema_e3" : "save_failed",
      };
    }
    const result = (data ?? {}) as Record<string, unknown>;
    if (result.ok !== true) {
      if (result.diagnostic && typeof result.diagnostic === "object") {
        logPrepareDiagnostic(
          serializePrepareDiagnostic(
            buildPrepareExceptionDiagnostic({
              correlationId,
              draftId,
              diagnostic: result.diagnostic,
            })
          )
        );
        return { ok: false as const, code: "save_failed" };
      }
      const code = String(result.code ?? "save_failed");
      logPrepareDiagnostic(
        serializePrepareDiagnostic(
          buildPrepareResultDiagnostic({
            correlationId,
            draftId,
            code,
          })
        )
      );
      return { ok: false as const, code };
    }
    revalidatePath(EMAILING_PATH);
    return {
      ok: true as const,
      campaignId: String(result.campaign_id ?? ""),
      status: "draft" as const,
    };
  } catch {
    logPrepareDiagnostic(
      serializePrepareDiagnostic(
        buildPrepareThrowDiagnostic({
          correlationId,
          draftId,
        })
      )
    );
    return { ok: false as const, code: "save_failed" };
  }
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
    replyReady:
      data?.reply_to_confirmed === true &&
      typeof data?.reply_to_email === "string" &&
      data.reply_to_email.includes("@"),
    replyToConfirmed: data?.reply_to_confirmed === true,
    replyToEmail:
      typeof data?.reply_to_email === "string" ? data.reply_to_email : null,
  };
}

export type { RecipientPreview };
