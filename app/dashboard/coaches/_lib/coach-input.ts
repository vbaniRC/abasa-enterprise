const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNSAFE_SEARCH = /[,"()\\]/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CoachContactInput = {
  firstName: unknown;
  lastName: unknown;
  email: unknown;
  phone?: unknown;
  active?: unknown;
  clientClubId?: unknown;
  profileId?: unknown;
};

export type CoachContactDraft = {
  clubId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  active: boolean;
};

export type CoachEditInput = CoachContactInput & {
  coachId: unknown;
  active: unknown;
};

export type CoachEditDraft = CoachContactDraft & {
  coachId: string;
  active: boolean;
};

export type CoachDirectoryRow = {
  id: string;
  clubId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  active: boolean;
  linkedLogin: boolean;
  linkedMember: boolean;
  coachAccess: boolean;
  photoUrl: string | null;
  photoSource: "coach" | "member" | "none";
  programIds: string[];
  groupIds: string[];
  programsLabel: string;
  groupsLabel: string;
};

const INSERT_KEYS = [
  "club_id",
  "first_name",
  "last_name",
  "email",
  "phone",
  "active",
  "profile_id",
] as const;

const UPDATE_KEYS = [
  "first_name",
  "last_name",
  "email",
  "phone",
  "active",
] as const;

export function isFailure<T extends { ok: boolean }>(
  result: T
): result is Extract<T, { ok: false }> {
  return result.ok === false;
}

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

const PHONE_PATTERN = /^\+?[0-9][0-9\s()./-]*$/;

function phoneDigitCount(value: string) {
  return (value.match(/\d/g) ?? []).length;
}

export function normalizeCoachEmail(value: string) {
  return value.trim().replace(/\s+/g, "").toLocaleLowerCase("en-US");
}

function rejectIdentityFields(input: {
  clientClubId?: unknown;
  profileId?: unknown;
  sessionClubId: string;
}): { ok: false; message: string } | null {
  if (input.profileId != null && input.profileId !== "") {
    return { ok: false, message: "Profile is not part of a coach contact." };
  }

  if (
    input.clientClubId != null &&
    input.clientClubId !== "" &&
    input.clientClubId !== input.sessionClubId
  ) {
    return { ok: false, message: "Club is taken from your session." };
  }

  return null;
}

function parseNameAndContact(
  input: CoachContactInput,
  sessionClubId: string
):
  | { ok: true; contact: CoachContactDraft }
  | { ok: false; message: string } {
  if (typeof sessionClubId !== "string" || sessionClubId.length === 0) {
    return { ok: false, message: "Club not found." };
  }

  const identity = rejectIdentityFields({
    clientClubId: input.clientClubId,
    profileId: input.profileId,
    sessionClubId,
  });

  if (identity) {
    return identity;
  }

  const firstName = cleanText(input.firstName);
  const lastName = cleanText(input.lastName);
  const email = cleanText(input.email).replace(/\s+/g, "");
  const phone = cleanText(input.phone);

  if (!firstName) {
    return { ok: false, message: "First name is required." };
  }

  if (!lastName) {
    return { ok: false, message: "Last name is required." };
  }

  if (firstName.length > 80 || lastName.length > 80) {
    return { ok: false, message: "Name is too long." };
  }

  if (!email) {
    return { ok: false, message: "Email is required." };
  }

  if (
    !EMAIL_PATTERN.test(email) ||
    email.length > 160 ||
    /[\u0000-\u001F]/.test(email)
  ) {
    return { ok: false, message: "Enter a valid email." };
  }

  if (phone.length > 40 || /[\u0000-\u001F]/.test(phone)) {
    return { ok: false, message: "Phone is not valid." };
  }

  if (
    phone &&
    (!PHONE_PATTERN.test(phone) || phoneDigitCount(phone) < 6)
  ) {
    return { ok: false, message: "Phone is not valid." };
  }

  const active =
    input.active === undefined || input.active === null || input.active === ""
      ? true
      : parseCoachActive(input.active);

  if (active == null) {
    return { ok: false, message: "Active status is not valid." };
  }

  return {
    ok: true,
    contact: {
      clubId: sessionClubId,
      firstName,
      lastName,
      email,
      phone: phone || null,
      active,
    },
  };
}

export function parseCoachContact(
  input: CoachContactInput,
  sessionClubId: string
) {
  return parseNameAndContact(input, sessionClubId);
}

export function parseCoachActive(value: unknown): boolean | null {
  if (value === true || value === "true") {
    return true;
  }

  if (value === false || value === "false") {
    return false;
  }

  return null;
}

export function parseCoachId(value: unknown): string | null {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    return null;
  }

  return value.toLowerCase();
}

export function parseCoachEdit(
  input: CoachEditInput,
  sessionClubId: string
): { ok: true; contact: CoachEditDraft } | { ok: false; message: string } {
  const parsed = parseNameAndContact(input, sessionClubId);

  if (isFailure(parsed)) {
    return parsed;
  }

  const coachId = parseCoachId(input.coachId);

  if (!coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const active = parseCoachActive(input.active);

  if (active == null) {
    return { ok: false, message: "Active status is not valid." };
  }

  return {
    ok: true,
    contact: {
      ...parsed.contact,
      coachId,
      active,
    },
  };
}

export function coachInsertRow(contact: CoachContactDraft) {
  return {
    club_id: contact.clubId,
    first_name: contact.firstName,
    last_name: contact.lastName,
    email: contact.email,
    phone: contact.phone,
    active: contact.active,
    profile_id: null,
  };
}

export const COACH_DUPLICATE_EMAIL_MESSAGE =
  "A coach contact with this email already exists in this club.";

export function coachEmailTaken(
  email: string,
  existing: Array<{ id: string; email: string }>,
  excludeId?: string
) {
  const needle = normalizeCoachEmail(email);
  return existing.some(
    (row) =>
      row.id !== excludeId && normalizeCoachEmail(row.email) === needle
  );
}

export function coachUpdateRow(contact: CoachEditDraft) {
  return {
    first_name: contact.firstName,
    last_name: contact.lastName,
    email: contact.email,
    phone: contact.phone,
    active: contact.active,
  };
}

export function coachInsertKeys() {
  return [...INSERT_KEYS];
}

export function coachUpdateKeys() {
  return [...UPDATE_KEYS];
}

export function coachSearchTerm(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") {
        return item;
      }
    }
  }

  return "";
}

export function coachSearchOrFilter(raw: unknown): string | null {
  const term = coachSearchTerm(raw).trim().slice(0, 80);

  if (!term || UNSAFE_SEARCH.test(term) || /[\u0000-\u001F]/.test(term)) {
    return null;
  }

  const visible = term.replace(/[%_]/g, "");

  if (!visible) {
    return null;
  }

  const quoted = `"%${visible}%"`;

  return [
    `first_name.ilike.${quoted}`,
    `last_name.ilike.${quoted}`,
    `email.ilike.${quoted}`,
  ].join(",");
}

export function coachesVisibleToClub<T extends { clubId: string }>(
  rows: T[],
  clubId: string
): T[] {
  return rows.filter((row) => row.clubId === clubId);
}

type CoachOpenApiTable = {
  required?: unknown;
  properties?: Record<string, { format?: unknown; type?: unknown } | undefined>;
};

function coachesTable(spec: unknown): CoachOpenApiTable | null {
  if (!spec || typeof spec !== "object") {
    return null;
  }

  const root = spec as {
    definitions?: Record<string, unknown>;
    components?: { schemas?: Record<string, unknown> };
  };
  const definitions = root.definitions ?? root.components?.schemas;
  const coaches = definitions?.coaches;

  if (!coaches || typeof coaches !== "object") {
    return null;
  }

  return coaches as CoachOpenApiTable;
}

export type CoachSchemaInterpretation = {
  columnsReady: boolean;
  rlsVerified: boolean;
  identityReady: boolean;
};

/**
 * Columns come from the live OpenAPI catalog. RLS stays unverified unless a
 * caller supplies an explicit policy catalog. This module never treats the
 * repository schema as production.
 */
export function interpretCoachSchema(input: {
  openApiStatus: number;
  openApi: unknown;
  anonStatus: number | null;
  policyCatalog: string | null;
}): CoachSchemaInterpretation {
  const table = coachesTable(input.openApi);
  const required = Array.isArray(table?.required) ? table.required : [];
  const properties = table?.properties ?? {};
  const has = (name: string) => properties[name] != null;
  const columnsReady =
    input.openApiStatus === 200 &&
    has("club_id") &&
    has("first_name") &&
    has("last_name") &&
    has("email") &&
    has("phone") &&
    has("active") &&
    has("profile_id") &&
    required.includes("club_id") &&
    required.includes("first_name") &&
    required.includes("last_name") &&
    required.includes("email") &&
    !required.includes("profile_id") &&
    !required.includes("phone") &&
    properties.club_id?.format === "uuid" &&
    properties.profile_id?.format === "uuid";

  const catalog = input.policyCatalog;
  const anonDenied = input.anonStatus === 401 || input.anonStatus === 403;
  const managerPolicies =
    catalog != null &&
    catalog.includes("coaches_select_managers_same_club") &&
    catalog.includes("coaches_insert_managers_same_club") &&
    catalog.includes("coaches_update_managers_same_club") &&
    catalog.includes("coaches_delete_managers_same_club") &&
    catalog.includes("can_manage_club") &&
    catalog.includes("current_profile_club_id") &&
    !/using\s*\(\s*true\s*\)/i.test(catalog) &&
    !/(^|\s)true(\s|$)/i.test(catalog);

  const profiles =
    input.openApi && typeof input.openApi === "object"
      ? ((input.openApi as {
          definitions?: Record<string, { properties?: Record<string, unknown> }>;
          components?: {
            schemas?: Record<string, { properties?: Record<string, unknown> }>;
          };
        }).definitions ??
          (input.openApi as {
            components?: {
              schemas?: Record<string, { properties?: Record<string, unknown> }>;
            };
          }).components?.schemas)?.profiles
      : null;
  const identityReady =
    columnsReady &&
    has("member_id") &&
    has("photo_path") &&
    !required.includes("member_id") &&
    !required.includes("photo_path") &&
    Boolean(profiles?.properties?.coach_access);

  return {
    columnsReady,
    rlsVerified: columnsReady && anonDenied && managerPolicies,
    identityReady,
  };
}
