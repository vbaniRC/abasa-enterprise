/**
 * Members Import 1.0 — duplicate classification (Agent 2).
 *
 * SCHEMA MATCHING LIMITATION
 * --------------------------
 * `public.members` has NO `oib` and NO `external_code`. Identity matching is
 * therefore limited to club-scoped soft/exact signals on:
 *   first_name, last_name, email, phone, date_of_birth
 *
 * OIB / Šifra from the source file are preview-only (`schemaUnsupported`) and
 * MUST NOT be treated as durable identity keys in this milestone.
 *
 * CLASSIFICATION RULES
 * --------------------
 * 1. INVALID — row already has validation `error` issues → plannedAction `skip`.
 * 2. EXACT_MATCH — first_name + last_name + date_of_birth are all present and
 *    equal (normalized) to exactly one existing member.
 *    Default plannedAction: `review_existing` (operator may choose `skip`).
 *    Email alone is NEVER exact identity (parents often share one address).
 * 3. POSSIBLE_DUPLICATE — normalized name matches an existing member AND at
 *    least one of dob / email / phone soft-matches that same member; OR the
 *    same name+dob appears more than once within the import file.
 * 4. NEW — no existing or within-file evidence.
 * 5. NEEDS_REVIEW — conflicting evidence (e.g. name+dob points at member A
 *    while email/phone points at member B, or multiple exact name+dob hits).
 *
 * UPDATE EXISTING (MVP)
 * ---------------------
 * Updating existing members is not available. Classification never plans a
 * real update write. The planned-action token for that unavailable path is
 * `update_existing_unavailable` (reserved; not selected as the default for
 * EXACT_MATCH — defaults remain review_existing / skip).
 *
 * Pure functions only — no DB / network I/O.
 */

import type {
  DuplicateClass,
  ExistingMemberMatch,
  MappedImportValues,
  PlannedAction,
  ValidationIssue,
} from "./types";

/** Input member snapshot; `matchReasons` on input are ignored and recomputed. */
export type ExistingMemberCandidate = Omit<ExistingMemberMatch, "matchReasons"> & {
  matchReasons?: string[];
};

export type DuplicateClassificationInput = MappedImportValues & {
  issues?: ValidationIssue[];
  /** Optional 1-based source row number (used for within-file refs). */
  rowNumber?: number;
};

export type DuplicateClassification = {
  class: DuplicateClass;
  matches: ExistingMemberMatch[];
  plannedAction: PlannedAction;
};

const WITHIN_FILE_ID_BASE = -1_000_000;

function hasValidationErrors(issues: ValidationIssue[] | undefined): boolean {
  return (issues ?? []).some((issue) => issue.severity === "error");
}

function normalizeNamePart(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim().replace(/\s+/g, " ").toLocaleLowerCase("hr");
  return trimmed.length > 0 ? trimmed : null;
}

function namesMatch(
  a: { first_name: string | null; last_name: string | null },
  b: { first_name: string | null; last_name: string | null }
): boolean {
  const af = normalizeNamePart(a.first_name);
  const al = normalizeNamePart(a.last_name);
  const bf = normalizeNamePart(b.first_name);
  const bl = normalizeNamePart(b.last_name);
  if (!af || !al || !bf || !bl) return false;
  return af === bf && al === bl;
}

/** Normalize DOB to YYYY-MM-DD when recognizable; otherwise trimmed string. */
export function normalizeDob(value: string | null | undefined): string | null {
  if (value == null) return null;
  const raw = value.trim();
  if (!raw) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dmy = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(raw);
  if (dmy) {
    const dd = dmy[1].padStart(2, "0");
    const mm = dmy[2].padStart(2, "0");
    return `${dmy[3]}-${mm}-${dd}`;
  }

  return raw.toLocaleLowerCase("hr");
}

function dobSoftMatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const na = normalizeDob(a);
  const nb = normalizeDob(b);
  if (!na || !nb) return false;
  return na === nb;
}

export function normalizeEmail(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim().toLocaleLowerCase("hr");
  return trimmed.length > 0 ? trimmed : null;
}

function emailSoftMatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const na = normalizeEmail(a);
  const nb = normalizeEmail(b);
  if (!na || !nb) return false;
  return na === nb;
}

/** Digits only; strips a leading HR country code when the rest is long enough. */
export function normalizePhone(value: string | null | undefined): string | null {
  if (value == null) return null;
  let digits = value.replace(/\D+/g, "");
  if (!digits) return null;
  if (digits.startsWith("385") && digits.length > 9) {
    digits = digits.slice(3);
  }
  if (digits.startsWith("0") && digits.length > 1) {
    digits = digits.slice(1);
  }
  return digits.length > 0 ? digits : null;
}

function phoneSoftMatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  if (!na || !nb) return false;
  return na === nb;
}

function nameDobKey(row: MappedImportValues): string | null {
  const first = normalizeNamePart(row.first_name);
  const last = normalizeNamePart(row.last_name);
  const dob = normalizeDob(row.date_of_birth);
  if (!first || !last || !dob) return null;
  return `${last}|${first}|${dob}`;
}

function plannedActionFor(cls: DuplicateClass): PlannedAction {
  switch (cls) {
    case "NEW":
      return "import_as_new";
    case "INVALID":
      return "skip";
    case "EXACT_MATCH":
      // Default is review_existing; skip is the alternate operator choice.
      // update_existing_unavailable is reserved — never auto-selected here.
      return "review_existing";
    case "POSSIBLE_DUPLICATE":
    case "NEEDS_REVIEW":
      return "review_existing";
    default: {
      const _exhaustive: never = cls;
      return _exhaustive;
    }
  }
}

/**
 * When an operator explicitly requests "update existing", Import 1.0 must
 * surface this action instead of performing a write.
 */
export function unavailableUpdateAction(): PlannedAction {
  return "update_existing_unavailable";
}

type ScoredMatch = {
  member: ExistingMemberCandidate;
  reasons: string[];
  exactIdentity: boolean;
};

function scoreAgainstExisting(
  row: MappedImportValues,
  existing: ExistingMemberCandidate[]
): ScoredMatch[] {
  const scored: ScoredMatch[] = [];

  for (const member of existing) {
    if (!namesMatch(row, member)) continue;

    const reasons: string[] = ["name"];
    const dob = dobSoftMatch(row.date_of_birth, member.date_of_birth);
    const email = emailSoftMatch(row.email, member.email);
    const phone = phoneSoftMatch(row.phone, member.phone);

    if (dob) reasons.push("date_of_birth");
    if (email) reasons.push("email");
    if (phone) reasons.push("phone");

    // Name alone is insufficient — need at least one soft identity signal.
    if (!dob && !email && !phone) continue;

    const exactIdentity =
      Boolean(normalizeNamePart(row.first_name)) &&
      Boolean(normalizeNamePart(row.last_name)) &&
      Boolean(normalizeDob(row.date_of_birth)) &&
      dob;

    scored.push({ member, reasons, exactIdentity });
  }

  return scored;
}

function toExistingMemberMatch(scored: ScoredMatch): ExistingMemberMatch {
  return {
    id: scored.member.id,
    first_name: scored.member.first_name,
    last_name: scored.member.last_name,
    email: scored.member.email,
    phone: scored.member.phone,
    date_of_birth: scored.member.date_of_birth,
    matchReasons: [...scored.reasons],
  };
}

function classifyFromScored(scored: ScoredMatch[]): {
  class: Exclude<DuplicateClass, "INVALID">;
  matches: ExistingMemberMatch[];
} {
  if (scored.length === 0) {
    return { class: "NEW", matches: [] };
  }

  const exact = scored.filter((s) => s.exactIdentity);
  const matches = scored.map(toExistingMemberMatch);

  if (exact.length === 1 && scored.length === 1) {
    return { class: "EXACT_MATCH", matches };
  }

  if (exact.length > 1) {
    return { class: "NEEDS_REVIEW", matches };
  }

  // Conflicting: exact hit on one member, additional soft hit on another.
  if (exact.length === 1 && scored.length > 1) {
    return { class: "NEEDS_REVIEW", matches };
  }

  // Multiple non-exact soft matches against different people.
  if (scored.length > 1) {
    const distinctIds = new Set(scored.map((s) => s.member.id));
    if (distinctIds.size > 1) {
      return { class: "NEEDS_REVIEW", matches };
    }
  }

  return { class: "POSSIBLE_DUPLICATE", matches };
}

/**
 * Classify a single mapped import row against existing club members.
 *
 * Matching uses only first_name, last_name, email, phone, date_of_birth —
 * never oib or external_code (columns absent on `public.members`).
 */
export function classifyDuplicate(
  row: DuplicateClassificationInput,
  existing: ExistingMemberCandidate[]
): DuplicateClassification {
  if (hasValidationErrors(row.issues)) {
    const scored = scoreAgainstExisting(row, existing);
    return {
      class: "INVALID",
      matches: scored.map(toExistingMemberMatch),
      plannedAction: plannedActionFor("INVALID"),
    };
  }

  const { class: cls, matches } = classifyFromScored(
    scoreAgainstExisting(row, existing)
  );

  return {
    class: cls,
    matches,
    plannedAction: plannedActionFor(cls),
  };
}

function withinFileMatch(
  other: DuplicateClassificationInput,
  reason: string
): ExistingMemberMatch {
  const rowNumber = other.rowNumber ?? 0;
  return {
    id: WITHIN_FILE_ID_BASE - rowNumber,
    first_name: other.first_name ?? "",
    last_name: other.last_name ?? "",
    email: other.email,
    phone: other.phone,
    date_of_birth: other.date_of_birth,
    matchReasons: [reason, rowNumber > 0 ? `import_row:${rowNumber}` : "import_row"],
  };
}

/**
 * Classify every import row against existing members, then flag within-file
 * duplicates (same normalized name+dob appearing twice or more) as
 * POSSIBLE_DUPLICATE (INVALID rows stay INVALID; NEEDS_REVIEW is preserved).
 */
export function classifyImportRows(
  rows: DuplicateClassificationInput[],
  existingMembers: ExistingMemberCandidate[]
): DuplicateClassification[] {
  const results = rows.map((row) => classifyDuplicate(row, existingMembers));

  const keyToIndexes = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const key = nameDobKey(row);
    if (!key) return;
    const list = keyToIndexes.get(key) ?? [];
    list.push(index);
    keyToIndexes.set(key, list);
  });

  for (const indexes of Array.from(keyToIndexes.values())) {
    if (indexes.length < 2) continue;

    for (const index of indexes) {
      const current = results[index];
      if (current.class === "INVALID") continue;

      const peerMatches = indexes
        .filter((peer) => peer !== index)
        .map((peer) => withinFileMatch(rows[peer], "within_file_name_dob"));

      const mergedMatches = [...current.matches, ...peerMatches];
      const seen = new Set<number>();
      const dedupedMatches = mergedMatches.filter((match) => {
        if (seen.has(match.id)) return false;
        seen.add(match.id);
        return true;
      });

      if (current.class === "NEEDS_REVIEW") {
        results[index] = {
          class: "NEEDS_REVIEW",
          matches: dedupedMatches,
          plannedAction: plannedActionFor("NEEDS_REVIEW"),
        };
        continue;
      }

      // Within-file name+dob collision → POSSIBLE_DUPLICATE (including rows
      // that were NEW or EXACT_MATCH against the club roster).
      results[index] = {
        class: "POSSIBLE_DUPLICATE",
        matches: dedupedMatches,
        plannedAction: plannedActionFor("POSSIBLE_DUPLICATE"),
      };
    }
  }

  return results;
}
