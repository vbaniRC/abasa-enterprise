/**
 * Parent planning for Members Import 1.4 (Agent 2 — review-first, no writes).
 *
 * Schema reminder:
 * - public.parents(first_name, last_name, email, phone) — NO club_id
 * - public.members_parents(member_id, parent_id, relation)
 *
 * MVP / Import 1.4 strategy: preserve raw parent text; status none / deferred /
 * review only. Do NOT auto-insert parents, create Auth users, or send invitations.
 *
 * Reserved ParentLinkPlanStatus values `link_existing` and `create_candidate`
 * appear in notes as documentation only — planParentImport never selects them
 * while parent persistence and schema tenancy remain unresolved.
 *
 * Shared contact email across import rows must NOT imply member deduplication —
 * parent contact fields are advisory for follow-up linking only.
 *
 * Run tests: npx --yes tsx app/dashboard/members/import/_lib/parents.test.ts
 */

import type { ParentImportPlan, ParentLinkPlanStatus } from "./types";

/** Separators that indicate multiple parent names in one cell. */
const MULTI_PARENT_SEPARATOR =
  /\s+i\s+|[,;/&]|\s+and\s+/i;

const AUTH_NEVER_NOTE =
  "Import 1.4 never creates parent Auth users and never sends invitations (willCreateAuthUser=false).";

const SHARED_EMAIL_NOTE =
  "Shared parent email across member rows must not imply member deduplication; contact fields are advisory only.";

/**
 * Reserved write-path statuses (documented in notes only). Import 1.4 planning
 * never returns these — auto-write requires Option A parent tenancy first.
 */
const RESERVED_STATUS_NOTE =
  "Reserved statuses link_existing / create_candidate are documentation-only until parents.club_id + RLS (or equivalent tenancy) ships; Import 1.4 does not auto-select them and keeps parent writes disabled.";

/** Statuses that planParentImport may return while writes stay off. */
export const PARENT_PLAN_AUTO_STATUSES = [
  "none",
  "deferred",
  "review",
] as const satisfies readonly ParentLinkPlanStatus[];

/** Reserved statuses — never selected by planParentImport in this milestone. */
export const PARENT_PLAN_RESERVED_STATUSES = [
  "link_existing",
  "create_candidate",
] as const satisfies readonly ParentLinkPlanStatus[];

function normalizeRaw(rawParentNames: string | null | undefined): string | null {
  if (rawParentNames == null) return null;
  const trimmed = String(rawParentNames).trim().replace(/\s+/g, " ");
  return trimmed.length > 0 ? trimmed : null;
}

function looksLikeMultipleParents(raw: string): boolean {
  return MULTI_PARENT_SEPARATOR.test(raw);
}

/**
 * True when the cell is a single unambiguous Croatian-order "Prezime Ime"
 * (exactly two whitespace tokens, no multi-parent separators).
 */
function isSingleUnambiguousPrezimeIme(raw: string): boolean {
  if (looksLikeMultipleParents(raw)) return false;
  const tokens = raw.split(" ");
  return tokens.length === 2;
}

function baseNoteParts(contactSuffix: string): string {
  return `${AUTH_NEVER_NOTE} ${SHARED_EMAIL_NOTE} ${RESERVED_STATUS_NOTE}${contactSuffix}`;
}

export type PlanParentImportOptions = {
  /**
   * Import 1.6 — when the member email was classified as a shared family
   * contact, pass the normalized address so parent review notes can surface
   * it. No parent writes; advisory only.
   */
  familyContactHint?: string | null;
};

/**
 * Plan how (or whether) to handle parent data for one import row.
 *
 * - Empty → status `none`
 * - Single unambiguous "Prezime Ime" → `deferred` (linking is follow-up / manual)
 * - Multiple names / "i" separators / ambiguous → `review` (do not auto-split)
 *
 * Never returns `link_existing` or `create_candidate`.
 * Never sets willCreateAuthUser to true. Does not auto-insert into
 * public.parents or public.members_parents.
 */
export function planParentImport(
  rawParentNames: string | null | undefined,
  contactEmail?: string | null,
  contactPhone?: string | null,
  options?: PlanParentImportOptions
): ParentImportPlan {
  const raw = normalizeRaw(rawParentNames);
  const emailHint =
    contactEmail != null && String(contactEmail).trim()
      ? String(contactEmail).trim()
      : null;
  const phoneHint =
    contactPhone != null && String(contactPhone).trim()
      ? String(contactPhone).trim()
      : null;
  const familyContactHint =
    options?.familyContactHint != null &&
    String(options.familyContactHint).trim()
      ? String(options.familyContactHint).trim()
      : null;

  const contactBits: string[] = [];
  if (emailHint) contactBits.push(`email=${emailHint}`);
  if (phoneHint) contactBits.push(`phone=${phoneHint}`);
  if (familyContactHint) {
    contactBits.push(
      `family_contact_email=${familyContactHint} (shared member contact; no parent write)`
    );
  }
  const contactSuffix =
    contactBits.length > 0
      ? ` Contact hints preserved for manual follow-up (${contactBits.join(", ")}).`
      : "";

  if (raw == null) {
    return {
      raw: null,
      status: "none",
      note: `No parent names provided. ${baseNoteParts(contactSuffix)}`,
      willCreateAuthUser: false,
    };
  }

  if (looksLikeMultipleParents(raw)) {
    return {
      raw,
      status: "review",
      note:
        `Multiple or separator-joined parent names detected; do not auto-split. ` +
        `Preserve raw text for manual review / follow-up linking. ` +
        `${baseNoteParts(contactSuffix)}`,
      willCreateAuthUser: false,
    };
  }

  if (isSingleUnambiguousPrezimeIme(raw)) {
    return {
      raw,
      status: "deferred",
      note:
        `Single unambiguous "Prezime Ime" parent name preserved; linking to ` +
        `public.parents / members_parents is deferred to manual/follow-up ` +
        `(no auto-insert; parent persistence disabled). ${baseNoteParts(contactSuffix)}`,
      willCreateAuthUser: false,
    };
  }

  // One token, three+ tokens, or otherwise ambiguous — review, no auto-split.
  return {
    raw,
    status: "review",
    note:
      `Ambiguous parent name (not a single clear "Prezime Ime"); do not auto-split or insert. ` +
      `Preserve raw text for manual review. ${baseNoteParts(contactSuffix)}`,
    willCreateAuthUser: false,
  };
}
