/**
 * Parent planning for Members Import 1.0 (Agent 4).
 *
 * Schema reminder:
 * - public.parents(first_name, last_name, email, phone) — NO club_id
 * - public.members_parents(member_id, parent_id, relation)
 *
 * MVP strategy: preserve raw parent text; status deferred/review; do NOT
 * auto-insert parents or create Auth users / invitations in this milestone.
 *
 * Shared contact email across import rows must NOT imply member deduplication —
 * parent contact fields are advisory for follow-up linking only.
 *
 * Run tests: npx --yes tsx app/dashboard/members/import/_lib/parents.test.ts
 */

import type { ParentImportPlan } from "./types";

/** Separators that indicate multiple parent names in one cell. */
const MULTI_PARENT_SEPARATOR =
  /\s+i\s+|[,;/&]|\s+and\s+/i;

const AUTH_NEVER_NOTE =
  "Import 1.0 never creates parent Auth users and never sends invitations (willCreateAuthUser=false).";

const SHARED_EMAIL_NOTE =
  "Shared parent email across member rows must not imply member deduplication; contact fields are advisory only.";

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

/**
 * Plan how (or whether) to handle parent data for one import row.
 *
 * - Empty → status `none`
 * - Single unambiguous "Prezime Ime" → `deferred` (linking is follow-up / manual in MVP)
 * - Multiple names / "i" separators / ambiguous → `review` (do not auto-split)
 *
 * Never sets willCreateAuthUser to true. Does not auto-insert into
 * public.parents or public.members_parents.
 */
export function planParentImport(
  rawParentNames: string | null | undefined,
  contactEmail?: string | null,
  contactPhone?: string | null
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

  const contactBits: string[] = [];
  if (emailHint) contactBits.push(`email=${emailHint}`);
  if (phoneHint) contactBits.push(`phone=${phoneHint}`);
  const contactSuffix =
    contactBits.length > 0
      ? ` Contact hints preserved for manual follow-up (${contactBits.join(", ")}).`
      : "";

  if (raw == null) {
    return {
      raw: null,
      status: "none",
      note: `No parent names provided. ${AUTH_NEVER_NOTE} ${SHARED_EMAIL_NOTE}`,
      willCreateAuthUser: false,
    };
  }

  if (looksLikeMultipleParents(raw)) {
    return {
      raw,
      status: "review",
      note:
        `Multiple or separator-joined parent names detected; do not auto-split in MVP. ` +
        `Preserve raw text for manual review / follow-up linking. ` +
        `${AUTH_NEVER_NOTE} ${SHARED_EMAIL_NOTE}${contactSuffix}`,
      willCreateAuthUser: false,
    };
  }

  if (isSingleUnambiguousPrezimeIme(raw)) {
    return {
      raw,
      status: "deferred",
      note:
        `Single unambiguous "Prezime Ime" parent name preserved; linking to ` +
        `public.parents / members_parents is deferred to manual/follow-up in MVP ` +
        `(no auto-insert). ${AUTH_NEVER_NOTE} ${SHARED_EMAIL_NOTE}${contactSuffix}`,
      willCreateAuthUser: false,
    };
  }

  // One token, three+ tokens, or otherwise ambiguous — review, no auto-split.
  return {
    raw,
    status: "review",
    note:
      `Ambiguous parent name (not a single clear "Prezime Ime"); do not auto-split or insert. ` +
      `Preserve raw text for manual review. ${AUTH_NEVER_NOTE} ${SHARED_EMAIL_NOTE}${contactSuffix}`,
    willCreateAuthUser: false,
  };
}
