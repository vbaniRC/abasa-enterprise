"use server";

import { revalidatePath } from "next/cache";

import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { isCommunicationRecordId } from "@/app/dashboard/communications/_lib/emailing-navigation";
import {
  duplicateTemplateName,
  validateCommunicationContent,
  type CommunicationCategory,
} from "@/app/dashboard/communications/_lib/validation";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";
import { renderPreviewPlaceholders } from "@/app/dashboard/communications/_lib/placeholders";
import {
  getMembersAdminClient,
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";

const EMAILING_PATH = "/dashboard/communications/emailing";

type RpcResult = { ok?: boolean; code?: string; template_id?: string; draft_id?: string };

type QueryResult = {
  data: Record<string, unknown>[] | Record<string, unknown> | null;
  error: { message: string } | null;
};

type FilterBuilder = {
  eq: (column: string, value: string) => FilterBuilder;
  order: (
    column: string,
    options: { ascending: boolean }
  ) => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
};

type AuthClient = {
  from: (table: string) => {
    select: (columns: string) => FilterBuilder;
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type CommunicationTemplateRecord = {
  id: string;
  name: string;
  category: CommunicationCategory;
  subject: string;
  htmlBody: string;
  textBody: string;
  brandingEnabled: boolean;
  updatedAt: string;
};

export type CommunicationDraftRecord = {
  id: string;
  templateId: string | null;
  category: CommunicationCategory;
  subject: string;
  htmlBody: string;
  textBody: string;
  brandingEnabled: boolean;
  updatedAt: string;
};

export type CommunicationBranding = {
  clubName: string;
  logoUrl: string | null;
  officialEmail: string | null;
  displayName: string;
  brandingEnabled: boolean;
};

function authClient() {
  return getMembersAuthClient() as unknown as AuthClient;
}

function asCategory(value: unknown): CommunicationCategory {
  return value === "financial" || value === "marketing" ? value : "operational";
}

function schemaMissing(message: string | undefined) {
  return Boolean(
    message &&
      (/update_communication_/i.test(message) ||
        /delete_communication_/i.test(message) ||
        /set_communication_/i.test(message) ||
        /schema cache/i.test(message))
  );
}

function missingBrandingColumn(message: string | undefined) {
  return Boolean(message && /branding_enabled/i.test(message));
}

function mapTemplate(row: Record<string, unknown>): CommunicationTemplateRecord {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    category: asCategory(row.category),
    subject: String(row.subject ?? ""),
    htmlBody: sanitizeCommunicationHtml(String(row.html_body ?? "")),
    textBody: String(row.text_body ?? ""),
    brandingEnabled: row.branding_enabled !== false,
    updatedAt: String(row.updated_at ?? ""),
  };
}

function mapDraft(row: Record<string, unknown>): CommunicationDraftRecord {
  return {
    id: String(row.id),
    templateId: row.template_id ? String(row.template_id) : null,
    category: asCategory(row.category),
    subject: String(row.subject ?? ""),
    htmlBody: sanitizeCommunicationHtml(String(row.html_body ?? "")),
    textBody: String(row.text_body ?? ""),
    brandingEnabled: row.branding_enabled !== false,
    updatedAt: String(row.updated_at ?? ""),
  };
}

async function rpc(fn: string, args?: Record<string, unknown>) {
  const client = authClient();
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    return {
      ok: false as const,
      code: schemaMissing(error.message) ? "schema" : "save_failed",
    };
  }
  const result = (data ?? {}) as RpcResult;
  if (result.ok !== true) {
    return { ok: false as const, code: result.code ?? "save_failed" };
  }
  return { ok: true as const, result };
}

export async function loadCommunicationBranding(): Promise<
  | { ok: true; branding: CommunicationBranding }
  | { ok: false; code: string }
> {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false, code: "no_club" };
  }

  // public.club has no authenticated SELECT policy. Read the session club only,
  // after the manager gate, with the server-only service-role client.
  const clubQuery = await getMembersAdminClient()
    .from("club")
    .select("name, logo_url, sluzbeni_email")
    .eq("id", access.clubId)
    .maybeSingle();

  if (clubQuery.error || !clubQuery.data) {
    return { ok: false, code: "load_failed" };
  }

  const client = authClient();
  const settings = await client.rpc("get_communication_sender_settings");
  const settingsData =
    !settings.error && settings.data && typeof settings.data === "object"
      ? (settings.data as Record<string, unknown>)
      : null;

  const clubRow = clubQuery.data as Record<string, unknown>;
  const clubName = String(clubRow.name ?? "");
  return {
    ok: true,
    branding: {
      clubName,
      logoUrl: typeof clubRow.logo_url === "string" ? clubRow.logo_url : null,
      officialEmail:
        typeof clubRow.sluzbeni_email === "string" ? clubRow.sluzbeni_email : null,
      displayName:
        typeof settingsData?.display_name === "string" && settingsData.display_name
          ? settingsData.display_name
          : clubName,
      brandingEnabled: settingsData?.branding_enabled !== false,
    },
  };
}

export async function listCommunicationTemplates() {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club", templates: [] };
  }
  const client = authClient();
  const query = await client
    .from("communication_templates")
    .select(
      "id, name, category, subject, html_body, text_body, branding_enabled, updated_at"
    )
    .eq("club_id", access.clubId)
    .order("updated_at", { ascending: false });

  if (query.error) {
    if (missingBrandingColumn(query.error.message)) {
      const fallback = await client
        .from("communication_templates")
        .select("id, name, category, subject, html_body, text_body, updated_at")
        .eq("club_id", access.clubId)
        .order("updated_at", { ascending: false });
      if (fallback.error) {
        return { ok: false as const, code: "load_failed", templates: [] };
      }
      return {
        ok: true as const,
        templates: ((fallback.data as Record<string, unknown>[] | null) ?? []).map(
          mapTemplate
        ),
      };
    }
    return { ok: false as const, code: "load_failed", templates: [] };
  }

  return {
    ok: true as const,
    templates: ((query.data as Record<string, unknown>[] | null) ?? []).map(
      mapTemplate
    ),
  };
}

export async function listCommunicationDrafts() {
  await requireCommunicationsManager();
  const client = authClient();
  const query = await client
    .from("communication_drafts")
    .select(
      "id, template_id, category, subject, html_body, text_body, branding_enabled, updated_at"
    )
    .order("updated_at", { ascending: false });

  if (query.error) {
    if (missingBrandingColumn(query.error.message)) {
      const fallback = await client
        .from("communication_drafts")
        .select(
          "id, template_id, category, subject, html_body, text_body, updated_at"
        )
        .order("updated_at", { ascending: false });
      if (fallback.error) {
        return { ok: false as const, code: "load_failed", drafts: [] };
      }
      return {
        ok: true as const,
        drafts: ((fallback.data as Record<string, unknown>[] | null) ?? []).map(
          mapDraft
        ),
      };
    }
    return { ok: false as const, code: "load_failed", drafts: [] };
  }

  return {
    ok: true as const,
    drafts: ((query.data as Record<string, unknown>[] | null) ?? []).map(mapDraft),
  };
}

export async function getCommunicationTemplate(templateId: string) {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return { ok: false as const, code: "no_club" };
  }
  if (!isCommunicationRecordId(templateId)) {
    return { ok: false as const, code: "not_found" };
  }
  const client = authClient();
  const query = await client
    .from("communication_templates")
    .select(
      "id, name, category, subject, html_body, text_body, branding_enabled, updated_at"
    )
    .eq("id", templateId)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (query.error && missingBrandingColumn(query.error.message)) {
    const fallback = await client
      .from("communication_templates")
      .select("id, name, category, subject, html_body, text_body, updated_at")
      .eq("id", templateId)
      .eq("club_id", access.clubId)
      .maybeSingle();
    if (fallback.error) {
      return { ok: false as const, code: "load_failed" };
    }
    if (!fallback.data) {
      return { ok: false as const, code: "not_found" };
    }
    return {
      ok: true as const,
      template: mapTemplate(fallback.data as Record<string, unknown>),
    };
  }

  if (query.error) {
    return { ok: false as const, code: "load_failed" };
  }
  if (!query.data) {
    return { ok: false as const, code: "not_found" };
  }
  return {
    ok: true as const,
    template: mapTemplate(query.data as Record<string, unknown>),
  };
}

export async function getCommunicationDraft(draftId: string) {
  await requireCommunicationsManager();
  const client = authClient();
  const query = await client
    .from("communication_drafts")
    .select(
      "id, template_id, category, subject, html_body, text_body, branding_enabled, updated_at"
    )
    .eq("id", draftId)
    .maybeSingle();

  if (query.error && missingBrandingColumn(query.error.message)) {
    const fallback = await client
      .from("communication_drafts")
      .select("id, template_id, category, subject, html_body, text_body, updated_at")
      .eq("id", draftId)
      .maybeSingle();
    if (fallback.error || !fallback.data) {
      return { ok: false as const, code: "not_found" };
    }
    return {
      ok: true as const,
      draft: mapDraft(fallback.data as Record<string, unknown>),
    };
  }

  if (query.error || !query.data) {
    return { ok: false as const, code: "not_found" };
  }
  return { ok: true as const, draft: mapDraft(query.data as Record<string, unknown>) };
}

export async function createCommunicationTemplateAction(input: {
  name: string;
  category: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
}) {
  await requireCommunicationsManager();
  const validated = validateCommunicationContent({ ...input, requireName: true });
  if (!validated.ok) {
    return validated;
  }

  const created = await rpc("create_communication_template", {
    p_name: validated.value.name,
    p_category: validated.value.category,
    p_subject: validated.value.subject,
    p_html_body: validated.value.htmlBody,
    p_text_body: validated.value.textBody,
  });
  if (!created.ok || !created.result.template_id) {
    return { ok: false as const, code: created.ok ? "save_failed" : created.code };
  }

  if (!validated.value.brandingEnabled) {
    const branded = await rpc("set_communication_template_branding", {
      p_template_id: created.result.template_id,
      p_branding_enabled: false,
    });
    if (!branded.ok) {
      const removed = await rpc("delete_communication_template", {
        p_template_id: created.result.template_id,
      });
      if (!removed.ok) {
        return {
          ok: false as const,
          code: "branding_kept",
          templateId: created.result.template_id,
        };
      }
      return branded;
    }
  }

  revalidatePath(EMAILING_PATH);
  return { ok: true as const, templateId: created.result.template_id };
}

export async function updateCommunicationTemplateAction(input: {
  templateId: string;
  name: string;
  category: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
}) {
  await requireCommunicationsManager();
  const validated = validateCommunicationContent({ ...input, requireName: true });
  if (!validated.ok) {
    return validated;
  }

  const updated = await rpc("update_communication_template", {
    p_template_id: input.templateId,
    p_name: validated.value.name,
    p_category: validated.value.category,
    p_subject: validated.value.subject,
    p_html_body: validated.value.htmlBody,
    p_text_body: validated.value.textBody,
    p_branding_enabled: validated.value.brandingEnabled,
  });
  if (!updated.ok) {
    return updated;
  }
  revalidatePath(EMAILING_PATH);
  return { ok: true as const, templateId: input.templateId };
}

export async function duplicateCommunicationTemplateAction(templateId: string) {
  await requireCommunicationsManager();
  const existing = await getCommunicationTemplate(templateId);
  if (!existing.ok) {
    return existing;
  }

  return createCommunicationTemplateAction({
    name: duplicateTemplateName(existing.template.name),
    category: existing.template.category,
    subject: existing.template.subject,
    htmlBody: existing.template.htmlBody,
    brandingEnabled: existing.template.brandingEnabled,
  });
}

export async function deleteCommunicationTemplateAction(templateId: string) {
  await requireCommunicationsManager();
  const deleted = await rpc("delete_communication_template", {
    p_template_id: templateId,
  });
  if (!deleted.ok) {
    return deleted;
  }
  revalidatePath(EMAILING_PATH);
  return { ok: true as const };
}

export async function createCommunicationDraftAction(input: {
  category: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
  templateId?: string | null;
}) {
  await requireCommunicationsManager();
  const validated = validateCommunicationContent({
    ...input,
    requireName: false,
    requireSubject: false,
  });
  if (!validated.ok) {
    return validated;
  }

  if (input.templateId) {
    const template = await getCommunicationTemplate(input.templateId);
    if (!template.ok) {
      return { ok: false as const, code: "not_found" };
    }
  }

  const created = await rpc("create_communication_draft", {
    p_category: validated.value.category,
    p_reply_mode: "reply_enabled",
    p_subject: validated.value.subject,
    p_html_body: validated.value.htmlBody,
    p_text_body: validated.value.textBody,
    p_template_id: input.templateId ?? null,
  });
  if (!created.ok || !created.result.draft_id) {
    return { ok: false as const, code: created.ok ? "save_failed" : created.code };
  }

  if (!validated.value.brandingEnabled) {
    const branded = await rpc("set_communication_draft_branding", {
      p_draft_id: created.result.draft_id,
      p_branding_enabled: false,
    });
    if (!branded.ok) {
      const removed = await rpc("delete_communication_draft", {
        p_draft_id: created.result.draft_id,
      });
      if (!removed.ok) {
        return {
          ok: false as const,
          code: "branding_kept",
          draftId: created.result.draft_id,
        };
      }
      return branded;
    }
  }

  revalidatePath(EMAILING_PATH);
  return { ok: true as const, draftId: created.result.draft_id };
}

export async function prepareComposeFromTemplateAction(templateId: string) {
  const template = await getCommunicationTemplate(templateId);
  if (!template.ok) {
    return { ok: false as const, code: template.code };
  }
  return {
    ok: true as const,
    template: {
      id: template.template.id,
      name: template.template.name,
      category: template.template.category,
      subject: template.template.subject,
      htmlBody: template.template.htmlBody,
      textBody: template.template.textBody,
      brandingEnabled: template.template.brandingEnabled,
    },
  };
}

export async function createDraftFromTemplateAction(templateId: string) {
  await requireCommunicationsManager();
  const template = await getCommunicationTemplate(templateId);
  if (!template.ok) {
    return template;
  }

  return createCommunicationDraftAction({
    category: template.template.category,
    subject: template.template.subject,
    htmlBody: template.template.htmlBody,
    brandingEnabled: template.template.brandingEnabled,
    templateId: template.template.id,
  });
}

export async function updateCommunicationDraftAction(input: {
  draftId: string;
  category: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
}) {
  await requireCommunicationsManager();
  const validated = validateCommunicationContent({
    ...input,
    requireName: false,
    requireSubject: false,
  });
  if (!validated.ok) {
    return validated;
  }

  const updated = await rpc("update_communication_draft", {
    p_draft_id: input.draftId,
    p_category: validated.value.category,
    p_subject: validated.value.subject,
    p_html_body: validated.value.htmlBody,
    p_text_body: validated.value.textBody,
    p_branding_enabled: validated.value.brandingEnabled,
  });
  if (!updated.ok) {
    return updated;
  }
  revalidatePath(EMAILING_PATH);
  return { ok: true as const, draftId: input.draftId };
}

export async function deleteCommunicationDraftAction(draftId: string) {
  await requireCommunicationsManager();
  const deleted = await rpc("delete_communication_draft", {
    p_draft_id: draftId,
  });
  if (!deleted.ok) {
    return deleted;
  }
  revalidatePath(EMAILING_PATH);
  return { ok: true as const };
}

export async function buildCommunicationPreview(input: {
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
}) {
  const branding = await loadCommunicationBranding();
  if (!branding.ok) {
    return branding;
  }

  const clubName = branding.branding.clubName;
  return {
    ok: true as const,
    preview: {
      subject: renderPreviewPlaceholders(input.subject, clubName),
      htmlBody: sanitizeCommunicationHtml(
        renderPreviewPlaceholders(input.htmlBody, clubName)
      ),
      brandingEnabled: input.brandingEnabled && branding.branding.brandingEnabled,
      branding: branding.branding,
      sample: true as const,
    },
  };
}
