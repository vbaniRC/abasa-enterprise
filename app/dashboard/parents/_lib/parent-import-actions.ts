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
import { parseParentImportWorkbook } from "./parent-import-parse";
import {
  buildParentImportWrites,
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
  probeParentImportSchemaLive,
  probeParentsClubSchemaLive,
} from "./parent-schema";

export type ParentImportPreviewResult =
  | {
      ok: true;
      preview: ParentImportPreview;
      rows: ParentImportRowInput[];
      canConfirm: boolean;
    }
  | { ok: false; message: string };

async function managerClubId() {
  const access = await requireClubManager();
  return { access, clubId: access.clubId };
}

async function loadClubScope(clubId: string) {
  const supabase = getMembersAdminClient();
  const [{ data: members, error: memberError }, { data: parents, error: parentError }] =
    await Promise.all([
      supabase
        .from("members")
        .select("id, first_name, last_name, email, external_code, oib")
        .eq("club_id", clubId),
      supabase
        .from("parents")
        .select("id, first_name, last_name, email, phone")
        .eq("club_id", clubId),
    ]);

  if (memberError || parentError) {
    console.error("[parents-import] club scope failed", {
      code: memberError?.code ?? parentError?.code,
    });
    return null;
  }

  const children: ParentImportChild[] = (members ?? []).map((member) => ({
    id: member.id,
    firstName: member.first_name,
    lastName: member.last_name,
    email: member.email,
    externalCode: member.external_code,
    oib: member.oib,
  }));
  const clubParents: ParentImportParent[] = (parents ?? []).map((parent) => ({
    id: parent.id,
    firstName: parent.first_name,
    lastName: parent.last_name,
    email: parent.email,
    phone: parent.phone,
  }));
  const memberIds = children.map((child) => child.id);
  const { data: links, error: linkError } =
    memberIds.length === 0
      ? { data: [], error: null }
      : await supabase
          .from("members_parents")
          .select("member_id, parent_id")
          .in("member_id", memberIds);

  if (linkError) {
    console.error("[parents-import] links failed", { code: linkError.code });
    return null;
  }

  const existingLinks: ParentImportLink[] = (links ?? []).map((link) => ({
    memberId: link.member_id,
    parentId: link.parent_id,
  }));

  return { children, clubParents, existingLinks };
}

function idempotencyKey(clubId: string, rows: ParentImportRowInput[], resolutions: ParentImportResolution[]) {
  return createHash("sha256")
    .update(JSON.stringify({ clubId, rows, resolutions }))
    .digest("hex");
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

  const file = formData.get("file");

  if (!(file instanceof File)) {
    return { ok: false, message: "Choose an Excel file." };
  }

  const parsed = await parseParentImportWorkbook(Buffer.from(await file.arrayBuffer()));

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
    (await probeParentCreateRpcLive());

  return {
    ok: true,
    preview: planParentImportRows(parsed.rows, scope.children, scope.clubParents),
    rows: parsed.rows,
    canConfirm,
  };
}

export async function dryRunParentImport(input: {
  rows: ParentImportRowInput[];
  resolutions: ParentImportResolution[];
}): Promise<
  | { ok: true; writes: import("./parent-import-plan").ParentImportWrite[] }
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
    scope.existingLinks
  );

  if (planned.ok === false) {
    return planned;
  }

  return { ok: true, writes: planned.writes };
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

  if (!(await probeParentImportSchemaLive()) || !(await probeParentCreateRpcLive())) {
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
    scope.existingLinks
  );

  if (planned.ok === false) {
    return planned;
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
