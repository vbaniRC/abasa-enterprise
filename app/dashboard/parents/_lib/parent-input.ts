export const PARENT_RELATION_OPTIONS = [
  { value: "mother", label: "Mother" },
  { value: "father", label: "Father" },
  { value: "legal_guardian", label: "Legal Guardian" },
  { value: "other_guardian", label: "Other Guardian" },
  { value: "parent", label: "Parent" },
  { value: "guardian", label: "Guardian" },
  { value: "other", label: "Other contact" },
] as const;

export const PARENT_RELATION_FORM_OPTIONS = PARENT_RELATION_OPTIONS.filter(
  (option) =>
    option.value === "mother" ||
    option.value === "father" ||
    option.value === "legal_guardian" ||
    option.value === "other_guardian"
);

/** Version 1.0 default. The database rule table can raise this later. */
export const MAX_ACTIVE_PARENTS_PER_CHILD = 2;

export type ParentRelation = (typeof PARENT_RELATION_OPTIONS)[number]["value"];

const RELATION_VALUES = new Set<string>(
  PARENT_RELATION_OPTIONS.map((option) => option.value)
);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNSAFE_SEARCH = /[,"()\\]/;

export type ParentContactInput = {
  firstName: unknown;
  lastName: unknown;
  email?: unknown;
  phone?: unknown;
  clientClubId?: unknown;
};

export type ParentContactDraft = {
  clubId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
};

export type ParentDirectoryRow = {
  id: number;
  clubId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
};

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

const RELATION_ALIASES: Record<string, ParentRelation> = {
  mother: "mother",
  majka: "mother",
  father: "father",
  otac: "father",
  "legal guardian": "legal_guardian",
  legal_guardian: "legal_guardian",
  guardian: "guardian",
  "other guardian": "other_guardian",
  other_guardian: "other_guardian",
  parent: "parent",
  other: "other",
};

export function parseParentRelation(value: unknown): ParentRelation | null {
  if (value == null || value === "") {
    return "parent";
  }

  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  const alias = RELATION_ALIASES[normalized] ?? RELATION_ALIASES[value.trim()];

  if (alias) {
    return alias;
  }

  if (!RELATION_VALUES.has(value)) {
    return null;
  }

  return value as ParentRelation;
}

export function parentRelationLabel(relation: string | null) {
  return (
    PARENT_RELATION_OPTIONS.find((option) => option.value === relation)?.label ??
    "Parent"
  );
}

export function splitParentFullName(fullName: string):
  | { ok: true; firstName: string; lastName: string }
  | { ok: false; message: string } {
  const tokens = fullName.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);

  if (tokens.length < 2) {
    return {
      ok: false,
      message: "Enter the parent first name and last name.",
    };
  }

  return {
    ok: true,
    firstName: tokens.slice(0, -1).join(" "),
    lastName: tokens[tokens.length - 1] ?? "",
  };
}

export function normalizeParentEmail(value: string | null | undefined) {
  const email = (value ?? "").trim().toLowerCase();
  return email || null;
}

export function normalizeParentPhone(value: string | null | undefined) {
  const raw = (value ?? "").trim();

  if (!raw) {
    return null;
  }

  const plus = raw.startsWith("+") ? "+" : "";
  const digits = raw.replace(/\D/g, "");

  if (!digits) {
    return null;
  }

  return `${plus}${digits}`;
}

/**
 * Comparison key only. The stored phone text is left unchanged.
 * A key is returned only when the number is long enough to compare safely.
 * Croatian national numbers and +385 / 00385 forms share one key.
 */
export function reliableParentPhoneKey(value: string | null | undefined) {
  const raw = (value ?? "").trim();

  if (!raw) {
    return null;
  }

  let digits = raw.replace(/\D/g, "");

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  if (digits.startsWith("385")) {
    let national = digits.slice(3);

    if (national.startsWith("0")) {
      national = national.slice(1);
    }

    if (national.length >= 8 && national.length <= 9) {
      return `385${national}`;
    }
  }

  if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 10) {
    return `385${digits.slice(1)}`;
  }

  if (raw.startsWith("+") || raw.startsWith("00")) {
    return digits;
  }

  return digits;
}

export function activeParentLimitReached(activeCount: number, limit = MAX_ACTIVE_PARENTS_PER_CHILD) {
  return activeCount >= limit;
}

export function parseParentContact(
  input: ParentContactInput,
  sessionClubId: string
):
  | { ok: true; contact: ParentContactDraft }
  | { ok: false; message: string } {
  if (typeof sessionClubId !== "string" || sessionClubId.length === 0) {
    return { ok: false, message: "Club not found." };
  }

  if (
    input.clientClubId != null &&
    input.clientClubId !== "" &&
    input.clientClubId !== sessionClubId
  ) {
    return { ok: false, message: "Club is taken from your session." };
  }

  const firstName = cleanText(input.firstName);
  const lastName = cleanText(input.lastName);

  if (!firstName) {
    return { ok: false, message: "First name is required." };
  }

  if (!lastName) {
    return { ok: false, message: "Last name is required." };
  }

  if (firstName.length > 80 || lastName.length > 80) {
    return { ok: false, message: "Name is too long." };
  }

  const emailText = cleanText(input.email);
  const phoneText = cleanText(input.phone);

  if (emailText && !EMAIL_PATTERN.test(emailText)) {
    return { ok: false, message: "Enter a valid email or leave it blank." };
  }

  if (emailText.length > 160 || phoneText.length > 40) {
    return { ok: false, message: "Contact detail is too long." };
  }

  if (/[\u0000-\u001F]/.test(phoneText) || /[\u0000-\u001F]/.test(emailText)) {
    return { ok: false, message: "Contact detail is not valid." };
  }

  return {
    ok: true,
    contact: {
      clubId: sessionClubId,
      firstName,
      lastName,
      email: emailText || null,
      phone: phoneText || null,
    },
  };
}

/**
 * Builds a PostgREST OR filter whose values are quoted. Returns null when the
 * term could change the filter shape. Callers must still constrain club_id.
 */
export function isFailure<T extends { ok: boolean }>(
  result: T
): result is Extract<T, { ok: false }> {
  return result.ok === false;
}

export function parentSearchOrFilter(raw: string): string | null {
  const term = raw.trim().slice(0, 80);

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
    `phone.ilike.${quoted}`,
  ].join(",");
}

export function parentMatchesDirectorySearch(
  parent: {
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
  },
  raw: string
): boolean {
  const term = raw.trim().slice(0, 80).toLowerCase();

  if (!term) {
    return true;
  }

  if (UNSAFE_SEARCH.test(raw) || /[\u0000-\u001F]/.test(raw)) {
    return false;
  }

  const visible = term.replace(/[%_]/g, "");

  if (!visible) {
    return false;
  }

  const haystack = [
    parent.firstName,
    parent.lastName,
    `${parent.firstName} ${parent.lastName}`,
    parent.email ?? "",
    parent.phone ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (haystack.includes(visible)) {
    return true;
  }

  const queryKey = reliableParentPhoneKey(raw);
  const phoneKey = reliableParentPhoneKey(parent.phone);

  return Boolean(queryKey && phoneKey && phoneKey === queryKey);
}

export function memberMatchesDirectoryFilter(
  member: { id: number; firstName: string; lastName: string },
  raw: string
): boolean {
  const term = raw.trim().slice(0, 80).toLowerCase();

  if (!term || UNSAFE_SEARCH.test(raw) || /[\u0000-\u001F]/.test(raw)) {
    return false;
  }

  if (/^\d+$/.test(term) && String(member.id) === term) {
    return true;
  }

  const name = `${member.firstName} ${member.lastName}`.toLowerCase();
  return name.includes(term);
}

export const PARENT_DELETE_LINKED_MESSAGE =
  "This parent is still linked to one or more members. Unlink those members before deleting the parent. Members are not deleted.";

export function decideParentDeletion(linkedMemberCount: number):
  | { ok: true }
  | { ok: false; message: string } {
  if (linkedMemberCount > 0) {
    return { ok: false, message: PARENT_DELETE_LINKED_MESSAGE };
  }

  return { ok: true };
}

export function parentsVisibleToClub<T extends { clubId: string }>(
  rows: T[],
  clubId: string
): T[] {
  return rows.filter((row) => row.clubId === clubId);
}

export function linkDuplicateDecision(
  alreadyLinked: boolean
): "already_linked" | "insert" {
  return alreadyLinked ? "already_linked" : "insert";
}

export type ParentsClubOpenApiCheck = {
  required: boolean;
  formatUuid: boolean;
};

export function parentsClubIdFromOpenApi(spec: unknown): ParentsClubOpenApiCheck {
  const empty = { required: false, formatUuid: false };

  if (!spec || typeof spec !== "object") {
    return empty;
  }

  const root = spec as {
    definitions?: Record<string, unknown>;
    components?: { schemas?: Record<string, unknown> };
  };
  const definitions = root.definitions ?? root.components?.schemas;
  const parents = definitions?.parents;

  if (!parents || typeof parents !== "object") {
    return empty;
  }

  const table = parents as {
    required?: unknown;
    properties?: Record<string, { format?: unknown } | undefined>;
  };
  const required =
    Array.isArray(table.required) && table.required.includes("club_id");
  const formatUuid = table.properties?.club_id?.format === "uuid";

  return { required, formatUuid };
}

export type ParentsClubSchemaProbe = {
  columnSelectable: boolean;
  invalidUuidCode: string | null;
  openApiStatus: number;
  openApi: unknown;
};

/**
 * Fresh probe interpretation. A previous true result is not an input, so a
 * caller cannot reuse an earlier success.
 */
export function interpretParentsClubSchema(
  probe: ParentsClubSchemaProbe
): boolean {
  if (!probe.columnSelectable || probe.invalidUuidCode !== "22P02") {
    return false;
  }

  if (probe.openApiStatus !== 200) {
    return false;
  }

  const parsed = parentsClubIdFromOpenApi(probe.openApi);

  return parsed.required && parsed.formatUuid;
}
