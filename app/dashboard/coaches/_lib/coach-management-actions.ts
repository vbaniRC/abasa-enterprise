"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import {
  coachInsertRow,
  coachSearchOrFilter,
  coachSearchTerm,
  coachesVisibleToClub,
  coachUpdateRow,
  isFailure,
  parseCoachContact,
  parseCoachEdit,
  parseCoachId,
  type CoachContactInput,
  type CoachDirectoryRow,
  type CoachEditInput,
} from "@/app/dashboard/coaches/_lib/coach-input";
import {
  coachMutationMessage,
  decideCoachMutation,
  readCoachManagementWritesEnabled,
} from "@/app/dashboard/coaches/_lib/coach-management-gate";
import { probeCoachSchemaLive } from "@/app/dashboard/coaches/_lib/coach-schema";

const DIRECTORY_COLUMNS =
  "id, club_id, first_name, last_name, email, phone, active";

export type CoachActionResult =
  | { ok: true; message: string; coachId?: string }
  | { ok: false; message: string };

type CoachRow = {
  id: string;
  club_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  active: boolean;
  profile_id?: string | null;
};

function mapRow(row: CoachRow): CoachDirectoryRow {
  return {
    id: row.id,
    clubId: row.club_id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    active: row.active,
  };
}

async function managerContext() {
  const access = await requireClubManager();

  return {
    authenticated: true,
    authorised: access.canManageClub,
    clubId: access.clubId,
  };
}

export async function readCoachDirectoryState() {
  const access = await requireClubManager();
  const schema = await probeCoachSchemaLive();

  return {
    clubId: access.clubId,
    canWrite:
      readCoachManagementWritesEnabled() &&
      schema.columnsReady &&
      schema.rlsVerified,
    columnsReady: schema.columnsReady,
  };
}

export async function listCoachContacts(search: unknown): Promise<
  | { ok: true; coaches: CoachDirectoryRow[]; canWrite: boolean }
  | { ok: false; message: string; canWrite: false }
> {
  const access = await requireClubManager();

  if (!access.clubId) {
    return { ok: false, message: "Club not found.", canWrite: false };
  }

  const schema = await probeCoachSchemaLive();
  const canWrite =
    readCoachManagementWritesEnabled() &&
    schema.columnsReady &&
    schema.rlsVerified;

  if (!schema.columnsReady) {
    return {
      ok: false,
      message: coachMutationMessage("schema"),
      canWrite: false,
    };
  }

  const admin = getMembersAdminClient();

  if (!admin) {
    return {
      ok: false,
      message: coachMutationMessage("schema"),
      canWrite: false,
    };
  }

  let query = admin
    .from("coaches")
    .select(DIRECTORY_COLUMNS)
    .eq("club_id", access.clubId)
    .order("last_name", { ascending: true })
    .limit(200);

  const term = coachSearchTerm(search);
  const filter = coachSearchOrFilter(term);

  if (term.trim() && !filter) {
    return { ok: true, coaches: [], canWrite };
  }

  if (filter) {
    query = query.or(filter);
  }

  const { data, error } = await query;

  if (error || !data) {
    return {
      ok: false,
      message: "Could not load coaches.",
      canWrite: false,
    };
  }

  return {
    ok: true,
    canWrite,
    coaches: coachesVisibleToClub(
      (data as CoachRow[]).map(mapRow),
      access.clubId
    ),
  };
}

export async function getCoachContact(
  coachId: string
): Promise<
  | { ok: true; coach: CoachDirectoryRow; canWrite: boolean }
  | { ok: false; message: string; canWrite: false }
> {
  const access = await requireClubManager();
  const id = parseCoachId(coachId);

  if (!access.clubId || !id) {
    return { ok: false, message: "Coach not found.", canWrite: false };
  }

  const schema = await probeCoachSchemaLive();
  const canWrite =
    readCoachManagementWritesEnabled() &&
    schema.columnsReady &&
    schema.rlsVerified;

  if (!schema.columnsReady) {
    return {
      ok: false,
      message: coachMutationMessage("schema"),
      canWrite: false,
    };
  }

  const admin = getMembersAdminClient();

  if (!admin) {
    return {
      ok: false,
      message: coachMutationMessage("schema"),
      canWrite: false,
    };
  }

  const { data, error } = await admin
    .from("coaches")
    .select(DIRECTORY_COLUMNS)
    .eq("id", id)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (error) {
    return { ok: false, message: "Could not load this coach.", canWrite: false };
  }

  if (!data) {
    return { ok: false, message: "Coach not found.", canWrite: false };
  }

  const coach = mapRow(data as CoachRow);

  if (coach.clubId !== access.clubId) {
    return { ok: false, message: "Coach not found.", canWrite: false };
  }

  return { ok: true, coach, canWrite };
}

async function rejectClosedWrites(): Promise<CoachActionResult | null> {
  const access = await managerContext();
  const schema = await probeCoachSchemaLive();
  const decision = decideCoachMutation({
    authenticated: access.authenticated,
    authorised: access.authorised,
    clubId: access.clubId,
    writesEnabled: readCoachManagementWritesEnabled(),
    columnsReady: schema.columnsReady,
    rlsVerified: schema.rlsVerified,
  });

  if (isFailure(decision)) {
    return { ok: false, message: coachMutationMessage(decision.block) };
  }

  return null;
}

export async function createCoachContact(
  input: CoachContactInput
): Promise<CoachActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();

  if (blocked) {
    return blocked;
  }

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const parsed = parseCoachContact(input, access.clubId);

  if (isFailure(parsed)) {
    return parsed;
  }

  const admin = getMembersAdminClient();

  if (!admin) {
    return { ok: false, message: coachMutationMessage("schema") };
  }

  const row = coachInsertRow(parsed.contact);
  const { data, error } = await admin
    .from("coaches")
    .insert(row)
    .select("id, club_id, profile_id")
    .single();

  if (error || !data) {
    return { ok: false, message: "Could not save this coach." };
  }

  const saved = data as {
    id: string;
    club_id: string;
    profile_id: string | null;
  };

  if (saved.club_id !== access.clubId || saved.profile_id != null) {
    await admin
      .from("coaches")
      .delete()
      .eq("id", saved.id)
      .eq("club_id", saved.club_id);
    return { ok: false, message: "Could not save this coach." };
  }

  revalidatePath("/dashboard/coaches");
  return { ok: true, message: "Coach saved.", coachId: saved.id };
}

export async function updateCoachContact(
  input: CoachEditInput
): Promise<CoachActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();

  if (blocked) {
    return blocked;
  }

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const parsed = parseCoachEdit(input, access.clubId);

  if (isFailure(parsed)) {
    return parsed;
  }

  const admin = getMembersAdminClient();

  if (!admin) {
    return { ok: false, message: coachMutationMessage("schema") };
  }

  const { data: existing, error: existingError } = await admin
    .from("coaches")
    .select("id, club_id, profile_id")
    .eq("id", parsed.contact.coachId)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (existingError) {
    return { ok: false, message: "Could not save this coach." };
  }

  if (!existing || existing.club_id !== access.clubId) {
    return { ok: false, message: "Coach not found." };
  }

  const row = coachUpdateRow(parsed.contact);
  const { data, error } = await admin
    .from("coaches")
    .update(row)
    .eq("id", parsed.contact.coachId)
    .eq("club_id", access.clubId)
    .select("id, club_id, profile_id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, message: "Could not save this coach." };
  }

  if (
    data.club_id !== access.clubId ||
    data.profile_id !== existing.profile_id
  ) {
    return { ok: false, message: "Could not save this coach." };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${parsed.contact.coachId}`);
  return { ok: true, message: "Coach saved." };
}
