/**
 * Members Import 1.3 — explainable duplicate match evidence.
 *
 * Maps legacy matchReason string tokens → MatchReasonCode[], builds
 * MatchEvidence / DuplicateTransparency for UI and XLSX report consumers.
 *
 * Never emit full OIB; prefer generic copy ("The OIB matches…").
 * Soft email/phone alone must never read as confirmed identity.
 */

import type {
  DuplicateClass,
  DuplicateTransparency,
  ExistingMemberMatch,
  MatchEvidence,
  MatchReasonCode,
  MatchSourceKind,
  MatchStrength,
  SuggestedDuplicateAction,
} from "./types";

/** Synthetic within-file match ids are negative (see duplicates.ts). */
const WITHIN_FILE_ID_BASE = -1_000_000;

const STRONG_PRIMARY_ORDER: MatchReasonCode[] = [
  "CONFLICTING_IDENTITY",
  "SAME_OIB",
  "SAME_EXTERNAL_CODE",
  "SAME_NAME_DOB",
];

/**
 * Map legacy `matchReasons` tokens to stable MatchReasonCode values.
 * Unknown / structural tokens (e.g. `import_row:N`, bare `name`) are skipped.
 */
export function legacyTokensToReasonCodes(
  tokens: readonly string[]
): MatchReasonCode[] {
  const codes: MatchReasonCode[] = [];
  const add = (code: MatchReasonCode) => {
    if (!codes.includes(code)) codes.push(code);
  };

  const set = new Set(tokens);
  const hasName = set.has("name");
  const hasDob = set.has("date_of_birth");

  if (set.has("oib")) {
    add("SAME_OIB");
    add("EXISTING_DATABASE_MATCH");
  }
  if (set.has("external_code")) {
    add("SAME_EXTERNAL_CODE");
    add("EXISTING_DATABASE_MATCH");
  }
  if (hasName && hasDob) {
    add("SAME_NAME_DOB");
  }
  if (set.has("oib_conflict") || set.has("external_code_conflict")) {
    add("CONFLICTING_IDENTITY");
    if (hasName && hasDob) {
      add("SAME_NAME_DOB");
    }
  }
  if (set.has("within_file_oib")) {
    add("WITHIN_FILE_DUPLICATE");
    add("SAME_OIB");
  }
  if (set.has("within_file_external_code")) {
    add("WITHIN_FILE_DUPLICATE");
    add("SAME_EXTERNAL_CODE");
  }
  if (set.has("within_file_name_dob")) {
    add("WITHIN_FILE_DUPLICATE");
    add("SAME_NAME_DOB");
  }
  if (set.has("email")) {
    add("SOFT_EMAIL");
  }
  if (set.has("phone")) {
    add("SOFT_PHONE");
  }

  return codes;
}

export function pickPrimaryReason(
  reasonCodes: readonly MatchReasonCode[]
): MatchReasonCode {
  if (reasonCodes.length === 0) {
    // Callers should not build evidence with empty codes; defensive fallback.
    return "SOFT_EMAIL";
  }
  for (const strong of STRONG_PRIMARY_ORDER) {
    if (reasonCodes.includes(strong)) return strong;
  }
  if (reasonCodes.includes("WITHIN_FILE_DUPLICATE")) {
    return "WITHIN_FILE_DUPLICATE";
  }
  if (reasonCodes.includes("EXISTING_DATABASE_MATCH")) {
    return "EXISTING_DATABASE_MATCH";
  }
  return reasonCodes[0];
}

function isWithinFileMatch(match: ExistingMemberMatch): boolean {
  if (match.id <= WITHIN_FILE_ID_BASE) return true;
  return match.matchReasons.some(
    (token) =>
      token.startsWith("within_file_") || token.startsWith("import_row")
  );
}

export function matchSourceKind(match: ExistingMemberMatch): MatchSourceKind {
  return isWithinFileMatch(match) ? "within_file" : "existing_member";
}

/** Parse 1-based source row from legacy `import_row:N` token. */
export function matchingRowNumberFromReasons(
  tokens: readonly string[]
): number | null {
  for (const token of tokens) {
    const m = /^import_row:(\d+)$/.exec(token);
    if (m) {
      const n = Number(m[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
  }
  return null;
}

export function matchingMemberRefFor(
  match: ExistingMemberMatch,
  sourceKind: MatchSourceKind
): string | null {
  if (sourceKind !== "existing_member") return null;
  if (match.id <= 0) return null;
  return `club member #${match.id}`;
}

/**
 * True when the row-level NEEDS_REVIEW reflects hard identity conflict
 * (conflicting OIB/code tokens, or multiple strong-identity DB hits).
 */
export function rowHasHardIdentityConflict(
  classification: DuplicateClass,
  matches: readonly ExistingMemberMatch[]
): boolean {
  if (classification !== "NEEDS_REVIEW") return false;

  const allCodes = matches.flatMap((m) =>
    legacyTokensToReasonCodes(m.matchReasons)
  );
  if (allCodes.includes("CONFLICTING_IDENTITY")) return true;

  const strongDbHits = matches.filter((m) => {
    if (isWithinFileMatch(m)) return false;
    const codes = legacyTokensToReasonCodes(m.matchReasons);
    return (
      codes.includes("SAME_OIB") ||
      codes.includes("SAME_EXTERNAL_CODE") ||
      codes.includes("SAME_NAME_DOB")
    );
  });

  const distinctStrongIds = new Set(strongDbHits.map((m) => m.id));
  return distinctStrongIds.size > 1;
}

export function strengthForEvidence(
  classification: DuplicateClass,
  reasonCodes: readonly MatchReasonCode[],
  hardIdentityConflict: boolean
): MatchStrength {
  if (reasonCodes.includes("CONFLICTING_IDENTITY") || hardIdentityConflict) {
    if (classification === "NEEDS_REVIEW" || hardIdentityConflict) {
      return "conflicting_information";
    }
  }

  switch (classification) {
    case "EXACT_MATCH":
      return "strong_identifier";
    case "POSSIBLE_DUPLICATE":
      return "possible_match";
    case "NEEDS_REVIEW":
      return reasonCodes.includes("CONFLICTING_IDENTITY") || hardIdentityConflict
        ? "conflicting_information"
        : "possible_match";
    case "INVALID":
    case "NEW":
      if (reasonCodes.includes("CONFLICTING_IDENTITY")) {
        return "conflicting_information";
      }
      if (
        reasonCodes.includes("SAME_OIB") ||
        reasonCodes.includes("SAME_EXTERNAL_CODE") ||
        (reasonCodes.includes("SAME_NAME_DOB") &&
          !reasonCodes.includes("WITHIN_FILE_DUPLICATE"))
      ) {
        return "strong_identifier";
      }
      return "possible_match";
    default: {
      const _exhaustive: never = classification;
      return _exhaustive;
    }
  }
}

export function suggestedActionFor(
  classification: DuplicateClass,
  strength: MatchStrength
): SuggestedDuplicateAction {
  switch (classification) {
    case "NEW":
      return "import_as_new";
    case "INVALID":
      return "skip";
    case "EXACT_MATCH":
      return "review_existing";
    case "POSSIBLE_DUPLICATE":
      return "review_existing";
    case "NEEDS_REVIEW":
      return strength === "conflicting_information"
        ? "manual_verification_required"
        : "review_existing";
    default: {
      const _exhaustive: never = classification;
      return _exhaustive;
    }
  }
}

/** Short human summary — no full OIB, no extra PII. */
export function summaryForEvidence(
  reasonCodes: readonly MatchReasonCode[],
  sourceKind: MatchSourceKind,
  matchingRowNumber: number | null,
  matchingMemberRef: string | null
): string {
  const where =
    sourceKind === "within_file"
      ? matchingRowNumber != null
        ? `another row in this file (row ${matchingRowNumber})`
        : "another row in this file"
      : matchingMemberRef
        ? `an existing ${matchingMemberRef}`
        : "an existing club member";

  if (reasonCodes.includes("CONFLICTING_IDENTITY")) {
    return `Conflicting identity signals versus ${where}. Manual verification required.`;
  }
  if (reasonCodes.includes("SAME_OIB")) {
    return `The OIB matches ${where}.`;
  }
  if (reasonCodes.includes("SAME_EXTERNAL_CODE")) {
    return `The external member code matches ${where}.`;
  }
  if (reasonCodes.includes("SAME_NAME_DOB")) {
    if (reasonCodes.includes("WITHIN_FILE_DUPLICATE")) {
      return `The same name and date of birth appear on ${where}.`;
    }
    return `Name and date of birth match ${where}.`;
  }
  if (reasonCodes.includes("SOFT_EMAIL") && reasonCodes.includes("SOFT_PHONE")) {
    return `Shared email and phone with ${where} (not confirmed identity).`;
  }
  if (reasonCodes.includes("SOFT_EMAIL")) {
    return `Shared email with ${where} (not confirmed identity).`;
  }
  if (reasonCodes.includes("SOFT_PHONE")) {
    return `Shared phone with ${where} (not confirmed identity).`;
  }
  if (reasonCodes.includes("WITHIN_FILE_DUPLICATE")) {
    return `Possible duplicate of ${where}.`;
  }
  if (reasonCodes.includes("EXISTING_DATABASE_MATCH")) {
    return `Matches ${where}.`;
  }
  return `Possible match against ${where}.`;
}

export function buildMatchEvidence(
  match: ExistingMemberMatch,
  classification: DuplicateClass,
  hardIdentityConflict: boolean
): MatchEvidence {
  const reasonCodes = legacyTokensToReasonCodes(match.matchReasons);
  // Guarantee at least one code for structured consumers when legacy tokens
  // were only structural (should not happen for real scored matches).
  const codes: MatchReasonCode[] =
    reasonCodes.length > 0
      ? reasonCodes
      : matchSourceKind(match) === "within_file"
        ? ["WITHIN_FILE_DUPLICATE"]
        : ["EXISTING_DATABASE_MATCH"];

  const sourceKind = matchSourceKind(match);
  const matchingRowNumber =
    sourceKind === "within_file"
      ? matchingRowNumberFromReasons(match.matchReasons)
      : null;
  const matchingMemberRef = matchingMemberRefFor(match, sourceKind);
  const strength = strengthForEvidence(
    classification,
    codes,
    hardIdentityConflict
  );
  const primaryReason = pickPrimaryReason(codes);
  const suggestedAction = suggestedActionFor(classification, strength);
  const summary = summaryForEvidence(
    codes,
    sourceKind,
    matchingRowNumber,
    matchingMemberRef
  );

  return {
    reasonCodes: codes,
    primaryReason,
    sourceKind,
    matchingRowNumber,
    matchingMemberRef,
    strength,
    suggestedAction,
    summary,
  };
}

function evidenceRank(evidence: MatchEvidence): number {
  // Higher = better primary candidate.
  if (evidence.strength === "conflicting_information") return 300;
  if (evidence.strength === "strong_identifier") return 200;
  if (evidence.reasonCodes.includes("WITHIN_FILE_DUPLICATE")) return 50;
  return 100;
}

export function pickPrimaryEvidence(
  evidences: readonly MatchEvidence[]
): MatchEvidence | null {
  if (evidences.length === 0) return null;
  let best = evidences[0];
  for (let i = 1; i < evidences.length; i += 1) {
    const candidate = evidences[i];
    if (evidenceRank(candidate) > evidenceRank(best)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Attach `.evidence` on each match and build row-level DuplicateTransparency.
 */
export function attachMatchEvidence(
  classification: DuplicateClass,
  matches: ExistingMemberMatch[]
): {
  matches: ExistingMemberMatch[];
  transparency: DuplicateTransparency;
} {
  const hardConflict = rowHasHardIdentityConflict(classification, matches);
  const withEvidence = matches.map((match) => {
    const evidence = buildMatchEvidence(match, classification, hardConflict);
    return { ...match, evidence };
  });
  const evidences = withEvidence.map((m) => m.evidence!);
  const primary =
    classification === "NEW" && evidences.length === 0
      ? null
      : pickPrimaryEvidence(evidences);

  return {
    matches: withEvidence,
    transparency: {
      classification,
      evidences,
      primary,
    },
  };
}
