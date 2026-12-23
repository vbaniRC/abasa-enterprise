"use server";

import { createHash } from "node:crypto";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import type { MemberActionResult } from "@/app/dashboard/members/_lib/types";

import {
  decideParentMutation,
  parentMutationMessage,
  PARENT_MANAGEMENT_PREPARED_MESSAGE,
  readParentManagementWritesEnabled,
} from "./parent-management-gate";
import { isFailure } from "./parent-input";
import {
  inspectParentImportWorkbook,
  parseParentImportMapping,
  parseParentImportWorkbook,
  type ParentImportColumnInspection,
  type ParentImportMapping,
} from "./parent-import-parse";
import {
  buildParentImportWrites,
  canonicalParentImportKey,
  summarizeParentImportWrites,
  planParentImportRows,
  type ParentImportChild,
  type ParentImportLink,
  type ParentImportParent,
  type ParentImportPreview,
  type ParentImportResolution,
  type ParentImportRowInput,
} from "./parent-import-plan";
import {
  probeParentCreateRpcLive,
  probeParentImportDuplicateGuardLive,
  probeParentImportSchemaLive,
  probeParentsClubSchemaLive,
} from "./parent-schema";

export type ParentImportInspectResult =
  | {
      ok: true;
      columns: ParentImportColumnInspection[];
      mapping: ParentImportMapping;
    }
  | { ok: false; message: string };

export type ParentImportPreviewResult =
  | {
      ok: true;
      preview: ParentImportPreview;
      rows: ParentImportRowInput[];
      columns: ParentImportColumnInspection[];
      mapping: ParentImportMapping;
      clubChildren: Array<{ id: number; firstName: string; lastName: string }>;
      canConfirm: boolean;
    }
  | { ok: false; message: string };

async function managerClubId() {
  const access = await requireClubManager();
  return { access, clubId: access.clubId };
}

const SCOPE_PAGE_SIZE = 1000;

async function loadClubScope(clubId: string) {
  const supabase = getMembersAdminClient();
  const members: Array<{
    id: number;
    first_name: string;
    last_name: string;
    email: string | null;
    external_code: string | null;
    oib: string | null;
  }> = [];
  const parents: Array<{
    id: number;
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
  }> = [];

  for (let from = 0; ; from += SCOPE_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("members")
      .select("id, first_name, last_name, email, external_code, oib")
      .eq("club_id", clubId)
      .order("id", { ascending: true })
      .range(from, from + SCOPE_PAGE_SIZE - 1);

    if (error) {
      console.error("[parents-import] club members failed", { code: error.code });
      return null;
    }

    members.push(...(data ?? []));
    if (!data || data.length < SCOPE_PAGE_SIZE) {
      break;
    }
  }

  for (let from = 0; ; from += SCOPE_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("parents")
      .select("id, first_name, last_name, email, phone")
      .eq("club_id", clubId)
      .order("id", { ascending: true })
      .range(from, from + SCOPE_PAGE_SIZE - 1);

    if (error) {
      console.error("[parents-import] club parents failed", { code: error.code });
      return null;
    }

    parents.push(...(data ?? []));
    if (!data || data.length < SCOPE_PAGE_SIZE) {
      break;
    }
  }

  const children: ParentImportChild[] = members.map((member) => ({
    id: member.id,
    firstName: member.first_name,
    lastName: member.last_name,
    email: member.email,
    externalCode: member.external_code,
    oib: member.oib,
  }));
  const clubParents: ParentImportParent[] = parents.map((parent) => ({
    id: parent.id,
    firstName: parent.first_name,
    lastName: parent.last_name,
    email: parent.email,
    phone: parent.phone,
  }));
  const existingLinks: ParentImportLink[] = [];

  for (let index = 0; index < children.length; index += 100) {
    const memberIds = children.slice(index, index + 100).map((child) => child.id);
    for (let from = 0; ; from += SCOPE_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("members_parents")
        .select("member_id, parent_id")
        .in("member_id", memberIds)
        .range(from, from + SCOPE_PAGE_SIZE - 1);

      if (error) {
        console.error("[parents-import] links failed", { code: error.code });
        return null;
      }

      existingLinks.push(
        ...(data ?? []).map((link) => ({
          memberId: link.member_id,
          parentId: link.parent_id,
        }))
      );

      if (!data || data.length < SCOPE_PAGE_SIZE) {
        break;
      }
    }
  }

  return { children, clubParents, existingLinks };
}

function idempotencyKey(clubId: string, rows: ParentImportRowInput[], resolutions: ParentImportResolution[]) {
  return createHash("sha256")
    .update(canonicalParentImportKey(clubId, rows, resolutions))
    .digest("hex");
}

async function readImportFile(formData: FormData) {
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return { ok: false as const, message: "Choose an Excel file." };
  }

  return { ok: true as const, buffer: Buffer.from(await file.arrayBuffer()) };
}

export async function inspectParentImport(
  formData: FormData
): Promise<ParentImportInspectResult> {
  const { clubId } = await managerClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  if (!(await probeParentsClubSchemaLive())) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const file = await readImportFile(formData);

  if (file.ok === false) {
    return file;
  }

  return inspectParentImportWorkbook(file.buffer);
}

export async function previewParentImport(
  formData: FormData
): Promise<ParentImportPreviewResult> {
  const { clubId } = await managerClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  if (!(await probeParentsClubSchemaLive())) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const file = await readImportFile(formData);

  if (file.ok === false) {
    return file;
  }

  const mappingText = formData.get("mapping");
  let mapping: ParentImportMapping | undefined;

  if (typeof mappingText === "string" && mappingText.trim()) {
    try {
      const parsedMapping = parseParentImportMapping(JSON.parse(mappingText));
      if (!parsedMapping) {
        return { ok: false, message: "The column mapping is not valid." };
      }
      mapping = parsedMapping;
    } catch {
      return { ok: false, message: "The column mapping is not valid." };
    }
  }

  const parsed = await parseParentImportWorkbook(file.buffer, mapping);

  if (parsed.ok === false) {
    return parsed;
  }

  const scope = await loadClubScope(clubId);

  if (!scope) {
    return { ok: false, message: "Unable to load this club's members and parents." };
  }

  const writesEnabled = readParentManagementWritesEnabled();
  const canConfirm =
    writesEnabled &&
    (await probeParentImportSchemaLive()) &&
    (await probeParentCreateRpcLive()) &&
    (await probeParentImportDuplicateGuardLive());

  return {
    ok: true,
    preview: planParentImportRows(parsed.rows, scope.children, scope.clubParents),
    rows: parsed.rows,
    columns: parsed.columns,
    mapping: parsed.mapping,
    clubChildren: scope.children.map((child) => ({
      id: child.id,
      firstName: child.firstName,
      lastName: child.lastName,
    })),
    canConfirm,
  };
}

export async function dryRunParentImport(input: {
  rows: ParentImportRowInput[];
  resolutions: ParentImportResolution[];
}): Promise<
  | {
      ok: true;
      writes: import("./parent-import-plan").ParentImportWrite[];
      summary: ReturnType<typeof summarizeParentImportWrites>;
    }
  | { ok: false; message: string }
> {
  const { clubId } = await managerClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  if (!(await probeParentsClubSchemaLive())) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const scope = await loadClubScope(clubId);

  if (!scope) {
    return { ok: false, message: "Unable to load this club's members and parents." };
  }

  const preview = planParentImportRows(input.rows, scope.children, scope.clubParents);
  const planned = buildParentImportWrites(
    preview,
    input.resolutions,
    scope.existingLinks,
    2,
    scope.children.map((child) => child.id)
  );

  if (planned.ok === false) {
    return planned;
  }

  return {
    ok: true,
    writes: planned.writes,
    summary: summarizeParentImportWrites(planned.writes),
  };
}

export async function confirmParentImport(input: {
  rows: ParentImportRowInput[];
  resolutions: ParentImportResolution[];
}): Promise<MemberActionResult> {
  const { access, clubId } = await managerClubId();

  const decision = decideParentMutation({
    authenticated: true,
    authorised: true,
    clubId,
    writesEnabled: readParentManagementWritesEnabled(),
    schemaReady: await probeParentsClubSchemaLive(),
  });

  if (isFailure(decision)) {
    return { ok: false, message: parentMutationMessage(decision.block) };
  }

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  if (
    !(await probeParentImportSchemaLive()) ||
    !(await probeParentCreateRpcLive()) ||
    !(await probeParentImportDuplicateGuardLive())
  ) {
    return {
      ok: false,
      message:
        "Parent import confirmation needs the reviewed database migration. Nothing was saved.",
    };
  }

  const scope = await loadClubScope(clubId);

  if (!scope) {
    return { ok: false, message: "Unable to load this club's members and parents." };
  }

  const preview = planParentImportRows(input.rows, scope.children, scope.clubParents);
  const planned = buildParentImportWrites(
    preview,
    input.resolutions,
    scope.existingLinks,
    2,
    scope.children.map((child) => child.id)
  );

  if (planned.ok === false) {
    return {
      ok: false,
      message: `${planned.message} Run preview and resolve again. Nothing was saved.`,
    };
  }

  const supabase = getMembersAdminClient();
  const key = idempotencyKey(clubId, input.rows, input.resolutions);
  const { data, error } = await supabase.rpc("apply_parent_import_batch", {
    p_club_id: clubId,
    p_idempotency_key: key,
    p_actor_profile_id: access.user.id,
    p_writes: planned.writes,
  });

  if (error) {
    console.error("[parents-import] confirm failed", { code: error.code });
    return { ok: false, message: "Import was not saved." };
  }

  const result = data as {
    replayed?: boolean;
    created?: number;
    linked?: number;
    skipped?: number;
  } | null;

  if (result?.replayed) {
    return {
      ok: true,
      message: "This import was already confirmed. No second relationship was created.",
    };
  }

  return {
    ok: true,
    message: `Import confirmed. Created ${result?.created ?? 0}, linked ${result?.linked ?? 0}, skipped ${result?.skipped ?? 0}.`,
  };
}
