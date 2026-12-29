"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { todaysTrainingDateIso } from "@/app/dashboard/_lib/todays-training-date";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import {
  coachesDirectoryHref,
  coachesFilterLabel,
  filterCoachDirectory,
  parseCoachDirectoryFilters,
  resolveCoachAssignments,
  sanitizeCoachDirectoryFilters,
  type CoachDirectoryFilters,
  type CoachFilterOption,
  type CoachGroupFilterOption,
} from "@/app/dashboard/coaches/_lib/coach-directory";
import {
  buildCoachesExportWorkbook,
  coachExportName,
  coachesExportDate,
  coachesExportFilename,
} from "@/app/dashboard/coaches/_lib/coaches-export";
import {
  parseCoachesExportColumns,
  type CoachesPrintRow,
} from "@/app/dashboard/coaches/_lib/coaches-print-columns";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import {
  COACH_DUPLICATE_EMAIL_MESSAGE,
  coachEmailTaken,
  coachInsertRow,
  coachesVisibleToClub,
  coachUpdateRow,
  isFailure,
  parseCoachActive,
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
import { canOwnerDeleteCoach } from "@/app/dashboard/coaches/_lib/coach-delete";
import {
  profileHasCoachAccess,
  resolveCoachPhotoSource,
} from "@/app/dashboard/coaches/_lib/coach-identity";
import {
  createMemberPhotoSignedUrls,
} from "@/app/dashboard/members/_lib/photos";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";

const DIRECTORY_COLUMNS =
  "id, club_id, first_name, last_name, email, phone, active, profile_id";
const DIRECTORY_COLUMNS_C2 =
  "id, club_id, first_name, last_name, email, phone, active, profile_id, member_id, photo_path";
const PAGE_SIZE = 200;

async function loadPagedRows<T>(
  run: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[] | null> {
  const rows: T[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);

    if (error) {
      return null;
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < PAGE_SIZE) {
      break;
    }
  }

  return rows;
}

export type CoachActionResult =
  | { ok: true; message: string; coachId?: string }
  | { ok: false; message: string };

export type CoachDirectoryPayload = {
  coaches: CoachDirectoryRow[];
  canWrite: boolean;
  canDelete: boolean;
  filters: CoachDirectoryFilters;
  programs: CoachFilterOption[];
  groups: CoachGroupFilterOption[];
  total: number;
};

type CoachRow = {
  id: string;
  club_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  active: boolean;
  profile_id: string | null;
  member_id?: number | null;
  photo_path?: string | null;
};

function emptyDirectoryRow(
  row: CoachRow,
  assignment?: {
    linkedLogin: boolean;
    programIds: string[];
    groupIds: string[];
    programsLabel: string;
    groupsLabel: string;
  }
): CoachDirectoryRow {
  const linkedLogin = assignment?.linkedLogin ?? Boolean(row.profile_id);
  return {
    id: row.id,
    clubId: row.club_id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    active: row.active,
    linkedLogin,
    linkedMember: Boolean(row.member_id),
    coachAccess: false,
    photoUrl: null,
    photoSource: "none",
    programIds: assignment?.programIds ?? [],
    groupIds: assignment?.groupIds ?? [],
    programsLabel:
      assignment?.programsLabel ??
      (linkedLogin ? "Unassigned" : "No linked login"),
    groupsLabel:
      assignment?.groupsLabel ??
      (linkedLogin ? "Unassigned" : "No linked login"),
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

async function loadClubPrograms(
  clubId: string
): Promise<CoachFilterOption[] | null> {
  const admin = getMembersAdminClient();
  const data = await loadPagedRows<{ id: string; name: string }>((from, to) =>
    admin
      .from("programs")
      .select("id, name")
      .eq("club_id", clubId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (!data) {
    return null;
  }

  return data.map((program) => ({
    id: program.id,
    name: program.name,
  }));
}

async function loadClubGroups(
  clubId: string
): Promise<CoachGroupFilterOption[] | null> {
  const admin = getMembersAdminClient();
  const data = await loadPagedRows<{
    id: string;
    name: string;
    program_id: string;
  }>((from, to) =>
    admin
      .from("groups")
      .select("id, name, program_id")
      .eq("club_id", clubId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (!data) {
    return null;
  }

  return data.map((group) => ({
    id: group.id,
    name: group.name,
    programId: group.program_id,
  }));
}

async function loadAllClubCoaches(
  clubId: string,
  identityReady: boolean
): Promise<CoachRow[] | null> {
  const admin = getMembersAdminClient();
  const rows = await loadPagedRows<CoachRow>((from, to) => {
    const query = admin.from("coaches");
    const selected = identityReady
      ? query.select(DIRECTORY_COLUMNS_C2)
      : query.select(DIRECTORY_COLUMNS);
    return selected
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
  });

  if (!rows) {
    return null;
  }

  return rows.filter((row) => row.club_id === clubId);
}

async function loadScheduleAssignments(clubId: string) {
  const admin = getMembersAdminClient();
  const data = await loadPagedRows<{
    coach_id: string | null;
    group_id: string;
    club_id: string;
    active: boolean;
  }>((from, to) =>
    admin
      .from("schedule")
      .select("coach_id, group_id, club_id, active")
      .eq("club_id", clubId)
      .eq("active", true)
      .not("coach_id", "is", null)
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (!data) {
    return null;
  }

  return data
    .filter((row) => row.club_id === clubId && row.coach_id && row.active)
    .map((row) => ({
      coachId: row.coach_id as string,
      groupId: row.group_id,
    }));
}

async function loadSessionAssignments(clubId: string) {
  const admin = getMembersAdminClient();
  const today = todaysTrainingDateIso();
  const [assignments, sessions] = await Promise.all([
    loadPagedRows<{
      profile_id: string | null;
      session_id: string;
      club_id: string;
      revoked_at: string | null;
    }>((from, to) =>
      admin
        .from("training_session_coaches")
        .select("profile_id, session_id, club_id, revoked_at")
        .eq("club_id", clubId)
        .is("revoked_at", null)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    loadPagedRows<{
      id: string;
      group_id: string;
      club_id: string;
      status: string;
      session_date: string;
    }>((from, to) =>
      admin
        .from("training_sessions")
        .select("id, group_id, club_id, status, session_date")
        .eq("club_id", clubId)
        .eq("status", "scheduled")
        .gte("session_date", today)
        .order("id", { ascending: true })
        .range(from, to)
    ),
  ]);

  if (!assignments || !sessions) {
    return null;
  }

  const groupBySession = new Map(
    sessions
      .filter(
        (session) =>
          session.club_id === clubId &&
          session.status === "scheduled" &&
          session.session_date >= today
      )
      .map((session) => [session.id, session.group_id])
  );

  return assignments
    .filter(
      (row) => row.club_id === clubId && row.profile_id && row.revoked_at == null
    )
    .map((row) => {
      const groupId = groupBySession.get(row.session_id);
      if (!groupId || !row.profile_id) {
        return null;
      }
      return { profileId: row.profile_id, groupId };
    })
    .filter((row): row is { profileId: string; groupId: string } => row != null);
}

async function loadDirectoryRows(clubId: string): Promise<
  | {
      coaches: CoachDirectoryRow[];
      programs: CoachFilterOption[];
      groups: CoachGroupFilterOption[];
    }
  | null
> {
  const schema = await probeCoachSchemaLive();
  const [rows, programs, groups, scheduleAssignments, sessionAssignments] =
    await Promise.all([
      loadAllClubCoaches(clubId, schema.identityReady),
      loadClubPrograms(clubId),
      loadClubGroups(clubId),
      loadScheduleAssignments(clubId),
      loadSessionAssignments(clubId),
    ]);

  if (
    !rows ||
    !programs ||
    !groups ||
    !scheduleAssignments ||
    !sessionAssignments
  ) {
    return null;
  }

  const assignments = resolveCoachAssignments({
    coaches: rows.map((row) => ({ id: row.id, profileId: row.profile_id })),
    groups,
    programs,
    scheduleAssignments,
    sessionAssignments,
  });

  const coaches = coachesVisibleToClub(
    rows.map((row) => emptyDirectoryRow(row, assignments.get(row.id))),
    clubId
  );

  if (!schema.identityReady) {
    return { programs, groups, coaches };
  }

  const admin = getMembersAdminClient();
  const profileIds = rows
    .map((row) => row.profile_id)
    .filter((id): id is string => Boolean(id));
  const memberIds = rows
    .map((row) => row.member_id)
    .filter((id): id is number => typeof id === "number");

  const [{ data: profiles }, { data: members }] = await Promise.all([
    profileIds.length
      ? admin
          .from("profiles")
          .select("id, role, coach_access, club_id")
          .eq("club_id", clubId)
          .in("id", profileIds)
      : Promise.resolve({ data: [] }),
    memberIds.length
      ? admin
          .from("members")
          .select("id, photo_path, club_id")
          .eq("club_id", clubId)
          .in("id", memberIds)
      : Promise.resolve({ data: [] }),
  ]);

  const profileById = new Map(
    ((profiles ?? []) as Array<{
      id: string;
      role: string | null;
      coach_access: boolean | null;
      club_id: string | null;
    }>)
      .filter((profile) => profile.club_id === clubId)
      .map((profile) => [profile.id, profile])
  );
  const memberPhotoById = new Map(
    ((members ?? []) as Array<{
      id: number;
      photo_path: string | null;
      club_id: string;
    }>)
      .filter((member) => member.club_id === clubId)
      .map((member) => [member.id, member.photo_path])
  );

  const resolved = coaches.map((coach) => {
    const row = rows.find((item) => item.id === coach.id);
    const profile = row?.profile_id ? profileById.get(row.profile_id) : null;
    const photo = resolveCoachPhotoSource({
      coachPhotoPath: row?.photo_path,
      memberPhotoPath:
        typeof row?.member_id === "number"
          ? memberPhotoById.get(row.member_id)
          : null,
    });
    return {
      ...coach,
      linkedMember: Boolean(row?.member_id),
      coachAccess: profile ? profileHasCoachAccess(profile) : false,
      photoSource: photo.source,
      photoPath: photo.path,
    };
  });

  let urlByPath = new Map<string, string>();
  try {
    urlByPath = await createMemberPhotoSignedUrls(
      getMembersAuthClient(),
      resolved.map((coach) => coach.photoPath)
    );
  } catch {
    urlByPath = new Map();
  }

  return {
    programs,
    groups,
    coaches: resolved.map(({ photoPath, ...coach }) => ({
      ...coach,
      photoUrl: photoPath ? urlByPath.get(photoPath) ?? null : null,
    })),
  };
}

export async function listCoachDirectory(rawFilters: {
  q?: unknown;
  search?: unknown;
  status?: unknown;
  program?: unknown;
  group?: unknown;
} = {}): Promise<
  | ({ ok: true } & CoachDirectoryPayload)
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
  const canDelete =
    canWrite && schema.identityReady && canOwnerDeleteCoach(access.profile);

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

  const loaded = await loadDirectoryRows(access.clubId);

  if (!loaded) {
    return {
      ok: false,
      message: "Could not load coaches.",
      canWrite: false,
    };
  }

  const requested = parseCoachDirectoryFilters(rawFilters);
  const filters = sanitizeCoachDirectoryFilters(
    requested,
    loaded.programs,
    loaded.groups
  );
  const coaches = filterCoachDirectory(loaded.coaches, filters);

  return {
    ok: true,
    canWrite,
    canDelete,
    coaches,
    filters,
    programs: loaded.programs,
    groups: loaded.groups,
    total: coaches.length,
  };
}

export async function listCoachContacts(search: unknown): Promise<
  | { ok: true; coaches: CoachDirectoryRow[]; canWrite: boolean }
  | { ok: false; message: string; canWrite: false }
> {
  const directory = await listCoachDirectory({ q: search });

  if (isFailure(directory)) {
    return directory;
  }

  return {
    ok: true,
    coaches: directory.coaches,
    canWrite: directory.canWrite,
  };
}

export async function getCoachContact(
  coachId: string
): Promise<
  | { ok: true; coach: CoachDirectoryRow; canWrite: boolean; canDelete: boolean }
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
  const canDelete =
    canWrite && schema.identityReady && canOwnerDeleteCoach(access.profile);

  if (!schema.columnsReady) {
    return {
      ok: false,
      message: coachMutationMessage("schema"),
      canWrite: false,
    };
  }

  const loaded = await loadDirectoryRows(access.clubId);

  if (!loaded) {
    return { ok: false, message: "Could not load this coach.", canWrite: false };
  }

  const coach = loaded.coaches.find((row) => row.id === id);

  if (!coach || coach.clubId !== access.clubId) {
    return { ok: false, message: "Coach not found.", canWrite: false };
  }

  return { ok: true, coach, canWrite, canDelete };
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

async function clubCoachEmails(clubId: string) {
  const admin = getMembersAdminClient();
  const data = await loadPagedRows<{
    id: string;
    email: string;
    club_id: string;
  }>((from, to) =>
    admin
      .from("coaches")
      .select("id, email, club_id")
      .eq("club_id", clubId)
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (!data) {
    return null;
  }

  return data
    .filter((row) => row.club_id === clubId)
    .map((row) => ({ id: row.id, email: row.email }));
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

  const existing = await clubCoachEmails(access.clubId);

  if (!existing) {
    return { ok: false, message: "Could not save this coach." };
  }

  if (coachEmailTaken(parsed.contact.email, existing)) {
    return { ok: false, message: COACH_DUPLICATE_EMAIL_MESSAGE };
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

  const emails = await clubCoachEmails(access.clubId);

  if (!emails) {
    return { ok: false, message: "Could not save this coach." };
  }

  if (coachEmailTaken(parsed.contact.email, emails, parsed.contact.coachId)) {
    return { ok: false, message: COACH_DUPLICATE_EMAIL_MESSAGE };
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

export async function setCoachContactActive(input: {
  coachId: unknown;
  active: unknown;
}): Promise<CoachActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();

  if (blocked) {
    return blocked;
  }

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const coachId = parseCoachId(input.coachId);
  const active = parseCoachActive(input.active);

  if (!coachId) {
    return { ok: false, message: "Coach not found." };
  }

  if (active == null) {
    return { ok: false, message: "Active status is not valid." };
  }

  const admin = getMembersAdminClient();

  if (!admin) {
    return { ok: false, message: coachMutationMessage("schema") };
  }

  const { data: existing, error: existingError } = await admin
    .from("coaches")
    .select("id, club_id, profile_id, first_name, last_name")
    .eq("id", coachId)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (existingError) {
    return { ok: false, message: "Could not update this coach." };
  }

  if (!existing || existing.club_id !== access.clubId) {
    return { ok: false, message: "Coach not found." };
  }

  const { data, error } = await admin
    .from("coaches")
    .update({ active })
    .eq("id", coachId)
    .eq("club_id", access.clubId)
    .select("id, club_id, profile_id, active")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, message: "Could not update this coach." };
  }

  if (
    data.club_id !== access.clubId ||
    data.profile_id !== existing.profile_id ||
    data.active !== active
  ) {
    return { ok: false, message: "Could not update this coach." };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  return {
    ok: true,
    message: active ? "Coach activated." : "Coach deactivated.",
    coachId,
  };
}

async function loadClubName(clubId: string): Promise<string> {
  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from("club")
    .select("name")
    .eq("id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load club.");
  }

  return data?.name?.trim() || "Club";
}

export async function listCoachesForExport(rawFilters: {
  q?: unknown;
  status?: unknown;
  program?: unknown;
  group?: unknown;
} = {}): Promise<{
  clubName: string;
  search: string;
  exportedOn: string;
  rows: CoachesPrintRow[];
}> {
  const access = await requireClubManager();
  const exportedOn = coachesExportDate();
  const requested = parseCoachDirectoryFilters(rawFilters);

  if (!access.clubId) {
    return {
      clubName: "Club",
      search: coachesFilterLabel(requested, [], []),
      exportedOn,
      rows: [],
    };
  }

  const schema = await probeCoachSchemaLive();

  if (!schema.columnsReady) {
    throw new Error("Unable to export coaches.");
  }

  const loaded = await loadDirectoryRows(access.clubId);

  if (!loaded) {
    throw new Error("Unable to export coaches.");
  }

  const filters = sanitizeCoachDirectoryFilters(
    requested,
    loaded.programs,
    loaded.groups
  );
  const coaches = filterCoachDirectory(loaded.coaches, filters);

  return {
    clubName: await loadClubName(access.clubId),
    search: coachesFilterLabel(filters, loaded.programs, loaded.groups),
    exportedOn,
    rows: coaches.map((coach) => ({
      name: coachExportName(coach.firstName, coach.lastName),
      email: coach.email,
      phone: coach.phone ?? "",
      programs: coach.programsLabel,
      groups: coach.groupsLabel,
      status: coach.active ? "Active" : "Inactive",
    })),
  };
}

export async function exportCoachesWorkbook(
  rawFilters: {
    q?: unknown;
    status?: unknown;
    program?: unknown;
    group?: unknown;
  } = {},
  columns?: readonly string[]
): Promise<{
  filename: string;
  base64: string;
}> {
  await requireClubManager();
  const selected = parseCoachesExportColumns(columns);
  if (selected.length === 0) {
    throw new Error("Select at least one column.");
  }
  const payload = await listCoachesForExport(rawFilters);
  const terminology = await loadClubCoachTerminology();
  const bytes = await buildCoachesExportWorkbook(payload.rows, selected, "en", terminology);
  return {
    filename: coachesExportFilename(payload.exportedOn),
    base64: Buffer.from(bytes).toString("base64"),
  };
}

export { coachesDirectoryHref };
