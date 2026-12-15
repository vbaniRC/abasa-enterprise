/**
 * Members Import 1.2 / 1.3 — duplicate classification + transparency.
 *
 * IDENTITY COLUMNS
 * ----------------
 * `public.members` now includes `oib` and `external_code`. Matching uses them
 * as durable club-scoped identity keys when present on the import row.
 *
 * CLASSIFICATION PRIORITY
 * -----------------------
 * 1. Valid 11-digit OIB (normalizeOibInput / validateOib): match existing where
 *    normalizeOibInput(member.oib) === normalized.
 *    → EXACT_MATCH if exactly one; NEEDS_REVIEW if multiple OIB hits, or OIB
 *      matches A while name+DOB strongly matches a different member B.
 * 2. Else non-blank external_code (trim): match existing club external_code
 *    case-sensitive / trim-equal. Same EXACT / NEEDS rules.
 * 3. Else name+DOB / soft email/phone rules (legacy Import 1.0 behaviour).
 * 4. Within-file: also detect duplicate OIB / external_code among rows
 *    (same treatment as name+dob collisions).
 *
 * HARD RULES
 * ----------
 * - Shared email alone is NEVER EXACT_MATCH (parents often share one address).
 * - Name alone is never definitive.
 * - Never auto-update; plannedAction for matches stays `review_existing`.
 *
 * Also:
 * INVALID — row already has validation `error` issues → plannedAction `skip`.
 * NEW — no existing or within-file evidence.
 *
 * IMPORT 1.3 TRANSPARENCY
 * -----------------------
 * Every match carries `.evidence: MatchEvidence`. Each classification includes
 * `transparency: DuplicateTransparency` for UI / report consumers. Legacy
 * `matchReasons` string tokens are preserved for regression.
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

import { attachMatchEvidence } from "./match-evidence";
import { normalizeOibInput, validateOib } from "./oib";
import type {
  DuplicateClass,
  DuplicateTransparency,
  ExistingMemberMatch,
  MappedImportValues,
  PlannedAction,
  ValidationIssue,
} from "./types";

/** Input member snapshot; `matchReasons` on input are ignored and recomputed. */
export type ExistingMemberCandidate = Omit<
  ExistingMemberMatch,
  "matchReasons" | "evidence"
> & {
  matchReasons?: string[];
  evidence?: ExistingMemberMatch["evidence"];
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
  /** Import 1.3 explainable evidence (always set). */
  transparency: DuplicateTransparency;
};

function finalizeClassification(
  cls: DuplicateClass,
  matches: ExistingMemberMatch[]
): DuplicateClassification {
  const { matches: withEvidence, transparency } = attachMatchEvidence(
    cls,
    matches
  );
  return {
    class: cls,
    matches: withEvidence,
    plannedAction: plannedActionFor(cls),
    transparency,
  };
}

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

/** Trim-equal external code; empty after trim → null. Case preserved. */
export function normalizeExternalCode(
  value: string | null | undefined
): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function nameDobKey(row: MappedImportValues): string | null {
  const first = normalizeNamePart(row.first_name);
  const last = normalizeNamePart(row.last_name);
  const dob = normalizeDob(row.date_of_birth);
  if (!first || !last || !dob) return null;
  return `${last}|${first}|${dob}`;
}

function oibKey(row: MappedImportValues): string | null {
  const result = validateOib(row.oib);
  if (!result.formatValid || !result.normalized) return null;
  return result.normalized;
}

function externalCodeKey(row: MappedImportValues): string | null {
  return normalizeExternalCode(row.external_code);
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
 * When an operator explicitly requests "update existing", Import must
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

function nameDobExactIdentity(
  row: MappedImportValues,
  member: ExistingMemberCandidate
): boolean {
  return (
    namesMatch(row, member) &&
    Boolean(normalizeDob(row.date_of_birth)) &&
    dobSoftMatch(row.date_of_birth, member.date_of_birth)
  );
}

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

    const exactIdentity = nameDobExactIdentity(row, member);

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
    oib: scored.member.oib ?? null,
    external_code: scored.member.external_code ?? null,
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
 * Strong identity via OIB. Returns null when the row has no valid 11-digit OIB
 * or when OIB is present but matches nobody (fall through to lower priorities).
 */
function classifyByOib(
  row: MappedImportValues,
  existing: ExistingMemberCandidate[]
): {
  class: Exclude<DuplicateClass, "INVALID">;
  matches: ExistingMemberMatch[];
} | null {
  const oibResult = validateOib(row.oib);
  if (!oibResult.formatValid || !oibResult.normalized) {
    return null;
  }

  const normalized = oibResult.normalized;
  const oibHits: ScoredMatch[] = [];

  for (const member of existing) {
    if (normalizeOibInput(member.oib) === normalized) {
      oibHits.push({
        member,
        reasons: ["oib"],
        exactIdentity: true,
      });
    }
  }

  if (oibHits.length === 0) {
    return null;
  }

  const oibIds = new Set(oibHits.map((h) => h.member.id));
  const conflictingNameDob: ScoredMatch[] = [];

  for (const member of existing) {
    if (oibIds.has(member.id)) continue;
    if (!nameDobExactIdentity(row, member)) continue;
    conflictingNameDob.push({
      member,
      reasons: ["name", "date_of_birth"],
      exactIdentity: true,
    });
  }

  const merged = [...oibHits, ...conflictingNameDob];
  const matches = merged.map(toExistingMemberMatch);

  if (oibHits.length > 1 || conflictingNameDob.length > 0) {
    return { class: "NEEDS_REVIEW", matches };
  }

  return { class: "EXACT_MATCH", matches };
}

/**
 * Strong identity via external_code. Returns null when blank or no hits.
 */
function classifyByExternalCode(
  row: MappedImportValues,
  existing: ExistingMemberCandidate[]
): {
  class: Exclude<DuplicateClass, "INVALID">;
  matches: ExistingMemberMatch[];
} | null {
  const code = normalizeExternalCode(row.external_code);
  if (!code) return null;

  const codeHits: ScoredMatch[] = [];

  for (const member of existing) {
    const memberCode = normalizeExternalCode(member.external_code);
    if (memberCode != null && memberCode === code) {
      codeHits.push({
        member,
        reasons: ["external_code"],
        exactIdentity: true,
      });
    }
  }

  if (codeHits.length === 0) {
    return null;
  }

  const codeIds = new Set(codeHits.map((h) => h.member.id));
  const conflictingNameDob: ScoredMatch[] = [];

  for (const member of existing) {
    if (codeIds.has(member.id)) continue;
    if (!nameDobExactIdentity(row, member)) continue;
    conflictingNameDob.push({
      member,
      reasons: ["name", "date_of_birth"],
      exactIdentity: true,
    });
  }

  const merged = [...codeHits, ...conflictingNameDob];
  const matches = merged.map(toExistingMemberMatch);

  if (codeHits.length > 1 || conflictingNameDob.length > 0) {
    return { class: "NEEDS_REVIEW", matches };
  }

  return { class: "EXACT_MATCH", matches };
}

/**
 * Classify a single mapped import row against existing club members.
 *
 * Priority: OIB → external_code → name+DOB / soft email/phone.
 * Always attaches MatchEvidence + DuplicateTransparency (Import 1.3).
 */
export function classifyDuplicate(
  row: DuplicateClassificationInput,
  existing: ExistingMemberCandidate[]
): DuplicateClassification {
  if (hasValidationErrors(row.issues)) {
    const scored = scoreAgainstExisting(row, existing);
    return finalizeClassification(
      "INVALID",
      scored.map(toExistingMemberMatch)
    );
  }

  const byOib = classifyByOib(row, existing);
  if (byOib) {
    return finalizeClassification(byOib.class, byOib.matches);
  }

  const byCode = classifyByExternalCode(row, existing);
  if (byCode) {
    return finalizeClassification(byCode.class, byCode.matches);
  }

  // Row carries a valid OIB/code that matched nobody: do not let name+DOB
  // EXACT_MATCH a member who already has a different identity value.
  const identityConflict = classifyIdentityConflictFallthrough(row, existing);
  if (identityConflict) {
    return finalizeClassification(
      identityConflict.class,
      identityConflict.matches
    );
  }

  const { class: cls, matches } = classifyFromScored(
    scoreAgainstExisting(row, existing)
  );

  return finalizeClassification(cls, matches);
}

/**
 * When the import row has a valid OIB (or non-blank external_code) that did not
 * match any existing member, still flag NEEDS_REVIEW if name+DOB points at a
 * member who already stores a *different* OIB / external_code.
 */
function classifyIdentityConflictFallthrough(
  row: MappedImportValues,
  existing: ExistingMemberCandidate[]
): {
  class: Exclude<DuplicateClass, "INVALID">;
  matches: ExistingMemberMatch[];
} | null {
  const rowOib = validateOib(row.oib);
  const rowHasValidOib = Boolean(rowOib.formatValid && rowOib.normalized);
  const rowCode = normalizeExternalCode(row.external_code);

  if (!rowHasValidOib && !rowCode) {
    return null;
  }

  const nameDobHits = existing.filter((member) =>
    nameDobExactIdentity(row, member)
  );
  if (nameDobHits.length === 0) {
    return null;
  }

  const conflicts: ScoredMatch[] = [];
  for (const member of nameDobHits) {
    const reasons: string[] = ["name", "date_of_birth"];
    let conflicted = false;

    if (rowHasValidOib && rowOib.normalized) {
      const memberOib = normalizeOibInput(member.oib);
      if (memberOib && memberOib !== rowOib.normalized) {
        reasons.push("oib_conflict");
        conflicted = true;
      }
    }

    if (rowCode) {
      const memberCode = normalizeExternalCode(member.external_code);
      if (memberCode && memberCode !== rowCode) {
        reasons.push("external_code_conflict");
        conflicted = true;
      }
    }

    if (conflicted) {
      conflicts.push({ member, reasons, exactIdentity: true });
    }
  }

  if (conflicts.length === 0) {
    return null;
  }

  return {
    class: "NEEDS_REVIEW",
    matches: conflicts.map(toExistingMemberMatch),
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
    oib: other.oib,
    external_code: other.external_code,
    matchReasons: [reason, rowNumber > 0 ? `import_row:${rowNumber}` : "import_row"],
  };
}

function applyWithinFileCollisions(
  rows: DuplicateClassificationInput[],
  results: DuplicateClassification[],
  keyOf: (row: MappedImportValues) => string | null,
  reason: string
): void {
  const keyToIndexes = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const key = keyOf(row);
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
        .map((peer) => withinFileMatch(rows[peer], reason));

      const mergedMatches = [...current.matches, ...peerMatches];
      const seen = new Set<number>();
      const dedupedMatches = mergedMatches.filter((match) => {
        if (seen.has(match.id)) return false;
        seen.add(match.id);
        return true;
      });

      if (current.class === "NEEDS_REVIEW") {
        results[index] = finalizeClassification("NEEDS_REVIEW", dedupedMatches);
        continue;
      }

      results[index] = finalizeClassification(
        "POSSIBLE_DUPLICATE",
        dedupedMatches
      );
    }
  }
}

/**
 * Classify every import row against existing members, then flag within-file
 * duplicates (same OIB, external_code, or name+dob appearing twice or more).
 * INVALID rows stay INVALID; NEEDS_REVIEW is preserved.
 */
export function classifyImportRows(
  rows: DuplicateClassificationInput[],
  existingMembers: ExistingMemberCandidate[]
): DuplicateClassification[] {
  const results = rows.map((row) => classifyDuplicate(row, existingMembers));

  applyWithinFileCollisions(rows, results, oibKey, "within_file_oib");
  applyWithinFileCollisions(
    rows,
    results,
    externalCodeKey,
    "within_file_external_code"
  );
  applyWithinFileCollisions(rows, results, nameDobKey, "within_file_name_dob");

  return results;
}
