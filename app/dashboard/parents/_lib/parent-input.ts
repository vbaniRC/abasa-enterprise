export const PARENT_RELATION_OPTIONS = [
  { value: "parent", label: "Parent" },
  { value: "guardian", label: "Guardian" },
  { value: "other", label: "Other contact" },
] as const;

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

export function parseParentRelation(value: unknown): ParentRelation | null {
  if (value == null || value === "") {
    return "parent";
  }

  if (typeof value !== "string" || !RELATION_VALUES.has(value)) {
    return null;
  }

  return value as ParentRelation;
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
  ].join(",");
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
