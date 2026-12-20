/**
 * Members Import 1.7 — manual resolution of within-file duplicate pairs
 * and owner-marked non-members.
 *
 * Fail-closed:
 * - Verified New candidates stay eligible under isMemberImportRowEligible.
 * - Possible matches, confirmed matches, and invalid rows stay out until
 *   (and unless) a within-file pair keeper is explicitly chosen.
 * - AUTO-SAFE is a recommendation only. It is not applied until the owner
 *   accepts it. Confirm stays blocked until every pair has keep-left,
 *   keep-right, or exclude-both.
 * - A populated external-code disagreement does not veto strong independent
 *   identity. That pair is owner review. Only the chosen keeper's code is
 *   retained; the other code is not merged or overwritten.
 * - An owner-review proposal is optional and is not applied on load. Bulk
 *   acceptance is a separate owner action from Apply safe recommendations,
 *   and the server recomputes eligibility before any payload is assembled.
 * - Role labels (coach, staff, administrator, former member, other) are
 *   stored only when the owner sends them. Never infer a role from a date
 *   of birth, name, email, parent text, or any other personal field.
 *
 * Decisions live in the wizard session. This module does not write members,
 * parents, profiles, or Auth users.
 */

import {
  classifyImportRows,
  normalizeDob,
  normalizeEmail,
  normalizeExternalCode,
  normalizePhone,
  type DuplicateClassification,
  type ExistingMemberCandidate,
} from "./duplicates";
import {
  classifyEmailDispositions,
  emailDispositionIssues,
  toRowEmailDisposition,
} from "./email-disposition";
import {
  legacyTokensToReasonCodes,
  matchSourceKind,
  matchingRowNumberFromReasons,
} from "./match-evidence";
import { canonicalizeMemberImport } from "./canonical-member-import";
import { boundImportHeaders } from "./import-bounds";
import { applyColumnMapping, suggestColumnMapping } from "./column-mapping";
import { planParentImport } from "./parents";
import { isMemberImportRowEligible } from "./selection";
import { validateOib } from "./oib";
import type {
  ImportRow,
  MappedImportValues,
  ParentLinkPlanStatus,
  ValidationIssue,
} from "./types";
import { validateMappedRow } from "./validate";

export const MANUAL_RESOLUTION_VERSION = 1 as const;

export type OwnerRowStatus =
  | "include_as_member"
  | "exclude_non_member"
  | "exclude_as_duplicate"
  | "needs_manual_review";

/** Review metadata only. Never a reason to create a coach, profile, or Auth row. */
export type NonMemberNote =
  | "coach"
  | "staff"
  | "administrator"
  | "former_member"
  | "other_non_member";

export type PairDecision =
  | "keep_left"
  | "keep_right"
  | "exclude_both"
  | "needs_manual_review";

export type ClusterDecision =
  | "exclude_all"
  | "needs_manual_review"
  | "keep_importable";

export type OwnerRowDecision = {
  status: OwnerRowStatus;
  note: NonMemberNote | null;
};

export type ManualResolutionDecisions = {
  pairs: Record<string, PairDecision>;
  clusters: Record<string, ClusterDecision>;
  rows: Record<string, OwnerRowDecision>;
};

export type PairRecommendation = {
  decision: "keep_left" | "keep_right";
  basis: "more_complete" | "equivalent";
};

/**
 * AUTO-SAFE may be applied in bulk only after the owner accepts it.
 * Owner review may carry a separate proposal. Manual required never does.
 */
export type DuplicateResolutionConfidence =
  | "auto_safe"
  | "owner_review"
  | "manual_required";

/**
 * Proposed keeper for an owner-review pair. It is not a decision.
 * External codes are included so the owner can see which code would be dropped.
 */
export type OwnerReviewProposal = {
  decision: "keep_left" | "keep_right";
  basis: "more_complete";
  keeperRowNumber: number;
  excludedRowNumber: number;
  leftExternalCode: string | null;
  rightExternalCode: string | null;
  externalCodesDiffer: true;
  identitySummary: string;
  completenessSummary: string;
  differences: string[];
  reason: string;
};

/** Client claim. The server recomputes this and rejects a mismatch. */
export type SubmittedPairRecommendation =
  | {
      decision: "keep_left" | "keep_right";
      basis: "more_complete" | "equivalent";
      confidence: "auto_safe";
    }
  | {
      decision: "keep_left" | "keep_right";
      basis: "more_complete";
      confidence: "owner_review";
    };

export type PairResolution = {
  confidence: DuplicateResolutionConfidence;
  /** Non-null only for AUTO-SAFE. Never applied without an owner decision. */
  recommendation: PairRecommendation | null;
};

export type WithinFilePair = {
  id: string;
  leftRowNumber: number;
  rightRowNumber: number;
  /** Stable labels such as "Same OIB". No personal values. */
  matchLabels: string[];
  confidence: DuplicateResolutionConfidence;
  /**
   * Set only for an AUTO-SAFE keeper. Conflicting or ambiguous pairs leave
   * this null. The UI must not apply it without an explicit owner action.
   */
  recommendation: PairRecommendation | null;
  /**
   * Set only for an undecided-eligible owner-review superset. Null when the
   * evidence is insufficient. Never applied by Apply safe recommendations.
   */
  ownerReviewProposal: OwnerReviewProposal | null;
};

export type WithinFileCluster = {
  id: string;
  rowNumbers: number[];
  /**
   * The one row the owner may keep. Set only when every other row is invalid
   * and cannot be imported. Null when the group is three or more mutual rows.
   */
  importableRowNumber: number | null;
};

export type ResolutionCounts = {
  includedNewCandidates: number;
  includedResolvedDuplicateKeepers: number;
  excludedDuplicateRows: number;
  excludedNonMemberRows: number;
  needsManualReview: number;
  invalid: number;
  finalMemberCandidateCount: number;
  /** Confirmed existing-member matches. Always excluded. */
  excludedConfirmedMatches: number;
  /** Club possible matches and identity conflicts that are not pair keepers. */
  excludedUnresolvedMatches: number;
};

export type RowResolutionOutcome =
  | "included_new"
  | "included_keeper"
  | "excluded_duplicate"
  | "excluded_non_member"
  | "needs_manual_review"
  | "invalid"
  | "excluded_confirmed"
  | "excluded_possible"
  | "unselected_new";

export type ManualResolutionAssessment = {
  /** False when the client contradicted the server classification. */
  rejected: boolean;
  /** True when the owner still owes a pair or row decision. */
  confirmBlocked: boolean;
  /** True only when a persistence payload may be assembled. */
  admitPayload: boolean;
  publicMessage: string;
  blockReasons: string[];
  rejectionReasons: string[];
  counts: ResolutionCounts;
  pairs: WithinFilePair[];
  clusters: WithinFileCluster[];
  /** Empty unless admitPayload is true. */
  admittedRowNumbers: number[];
  outcomes: Array<{ rowNumber: number; outcome: RowResolutionOutcome }>;
};

const OWNER_ROW_STATUSES = new Set<OwnerRowStatus>([
  "include_as_member",
  "exclude_non_member",
  "exclude_as_duplicate",
  "needs_manual_review",
]);

const NON_MEMBER_NOTES = new Set<NonMemberNote>([
  "coach",
  "staff",
  "administrator",
  "former_member",
  "other_non_member",
]);

const PAIR_DECISIONS = new Set<PairDecision>([
  "keep_left",
  "keep_right",
  "exclude_both",
  "needs_manual_review",
]);

const CLUSTER_DECISIONS = new Set<ClusterDecision>([
  "exclude_all",
  "needs_manual_review",
  "keep_importable",
]);

const PARENT_WRITE_STATUSES = new Set<ParentLinkPlanStatus>([
  "link_existing",
  "create_candidate",
]);

const EMPTY_COUNTS: ResolutionCounts = {
  includedNewCandidates: 0,
  includedResolvedDuplicateKeepers: 0,
  excludedDuplicateRows: 0,
  excludedNonMemberRows: 0,
  needsManualReview: 0,
  invalid: 0,
  finalMemberCandidateCount: 0,
  excludedConfirmedMatches: 0,
  excludedUnresolvedMatches: 0,
};

export function emptyManualResolutionDecisions(): ManualResolutionDecisions {
  return { pairs: {}, clusters: {}, rows: {} };
}

export function withPairDecision(
  decisions: ManualResolutionDecisions,
  pair: Pick<WithinFilePair, "id" | "leftRowNumber" | "rightRowNumber">,
  decision: PairDecision
): ManualResolutionDecisions {
  const rows = { ...decisions.rows };
  const clearInclude = (rowNumber: number) => {
    const key = String(rowNumber);
    const current = rows[key];
    if (current?.status === "include_as_member") {
      delete rows[key];
    }
  };
  if (decision === "keep_left") clearInclude(pair.rightRowNumber);
  else if (decision === "keep_right") clearInclude(pair.leftRowNumber);
  else {
    clearInclude(pair.leftRowNumber);
    clearInclude(pair.rightRowNumber);
  }
  return {
    ...decisions,
    pairs: { ...decisions.pairs, [pair.id]: decision },
    rows,
  };
}

/**
 * Fill unresolved AUTO-SAFE pairs with the recommended keeper.
 * Pairs the owner already decided, owner-review pairs, and manual-required
 * pairs are left unchanged. Confirm stays blocked while any pair is open.
 */
/**
 * True only when Apply safe recommendations would fill this pair.
 * Any existing decision, including needs_manual_review, is left alone.
 */
export function isApplicableAutoSafePair(
  pair: WithinFilePair,
  decisions: ManualResolutionDecisions
): boolean {
  return (
    pair.confidence === "auto_safe" &&
    pair.recommendation != null &&
    decisions.pairs[pair.id] == null
  );
}

export function applySafeDuplicateRecommendations(
  rows: readonly ImportRow[],
  decisions: ManualResolutionDecisions,
  existingMembers: readonly ExistingMemberCandidate[] = []
): ManualResolutionDecisions {
  const assessed = assessManualResolution(rows, decisions, existingMembers);
  let next = decisions;
  for (const pair of assessed.pairs) {
    if (!isApplicableAutoSafePair(pair, next)) continue;
    if (pair.recommendation == null) continue;
    next = withPairDecision(next, pair, pair.recommendation.decision);
  }
  return next;
}

/** Claims for keepers the owner already accepted as AUTO-SAFE. */
export function acceptedAutoSafeRecommendations(
  pairs: readonly WithinFilePair[],
  decisions: ManualResolutionDecisions
): Record<string, SubmittedPairRecommendation> {
  const recommendations: Record<string, SubmittedPairRecommendation> = {};
  for (const pair of pairs) {
    if (pair.confidence !== "auto_safe" || pair.recommendation == null) continue;
    if (decisions.pairs[pair.id] !== pair.recommendation.decision) continue;
    recommendations[pair.id] = {
      decision: pair.recommendation.decision,
      basis: pair.recommendation.basis,
      confidence: "auto_safe",
    };
  }
  return recommendations;
}

/**
 * Fill only the owner-review proposals the owner included after opening the
 * review list. Existing decisions, manual-required pairs, and pairs without
 * a current proposal are left unchanged.
 */
export function applyOwnerReviewProposals(
  rows: readonly ImportRow[],
  decisions: ManualResolutionDecisions,
  existingMembers: readonly ExistingMemberCandidate[] = [],
  acceptedPairIds: readonly string[] = []
): ManualResolutionDecisions {
  const accepted = new Set(acceptedPairIds);
  const assessed = assessManualResolution(rows, decisions, existingMembers);
  let next = decisions;
  for (const pair of assessed.pairs) {
    if (!accepted.has(pair.id)) continue;
    const proposal = pair.ownerReviewProposal;
    if (pair.confidence !== "owner_review" || proposal == null) continue;
    if (decisions.pairs[pair.id] != null) continue;
    next = withPairDecision(next, pair, proposal.decision);
  }
  return next;
}

/** Claims for owner-review keepers the owner already accepted. */
export function acceptedOwnerReviewRecommendations(
  pairs: readonly WithinFilePair[],
  decisions: ManualResolutionDecisions
): Record<string, SubmittedPairRecommendation> {
  const recommendations: Record<string, SubmittedPairRecommendation> = {};
  for (const pair of pairs) {
    const proposal = pair.ownerReviewProposal;
    if (pair.confidence !== "owner_review" || proposal == null) continue;
    if (decisions.pairs[pair.id] !== proposal.decision) continue;
    recommendations[pair.id] = {
      decision: proposal.decision,
      basis: "more_complete",
      confidence: "owner_review",
    };
  }
  return recommendations;
}

export type OwnerReviewBulkClaim = "keep_left" | "keep_right";

/**
 * Drop a bulk pair from the undo set once the owner changes its decision.
 * Choosing the same keeper again afterwards is a new manual decision.
 */
export function retainUneditedBulkUndo(
  applied: Readonly<Record<string, OwnerReviewBulkClaim>> | null,
  decisions: ManualResolutionDecisions
): Record<string, OwnerReviewBulkClaim> | null {
  if (applied == null) return null;
  const kept: Record<string, OwnerReviewBulkClaim> = {};
  for (const [id, decision] of Object.entries(applied)) {
    if (decisions.pairs[id] === decision) kept[id] = decision;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}

function pairRowNumbers(pairId: string): [number, number] | null {
  const parts = pairId.split("-");
  if (parts.length !== 2) return null;
  const left = Number(parts[0]);
  const right = Number(parts[1]);
  if (!Number.isInteger(left) || !Number.isInteger(right)) return null;
  return [left, right];
}

/**
 * Remove only the pair decisions this bulk acceptance still owns. A later
 * edit releases that pair. An inclusion mark on a reverted row is cleared so
 * the unresolved pair is not rejected. Other row decisions stay.
 */
export function revertBulkPairDecisions(
  decisions: ManualResolutionDecisions,
  applied: Readonly<Record<string, OwnerReviewBulkClaim>>
): ManualResolutionDecisions {
  const pairs = { ...decisions.pairs };
  const rows = { ...decisions.rows };
  for (const [id, decision] of Object.entries(applied)) {
    if (pairs[id] !== decision) continue;
    delete pairs[id];
    const numbers = pairRowNumbers(id);
    if (numbers == null) continue;
    for (const rowNumber of numbers) {
      const key = String(rowNumber);
      if (rows[key]?.status === "include_as_member") delete rows[key];
    }
  }
  return { ...decisions, pairs, rows };
}

/** Drop bulk claims for the pairs this undo reverts. Other claims stay. */
export function claimsAfterBulkUndo(
  claims: Readonly<Record<string, OwnerReviewBulkClaim>>,
  applied: Readonly<Record<string, OwnerReviewBulkClaim>>
): Record<string, OwnerReviewBulkClaim> {
  const kept: Record<string, OwnerReviewBulkClaim> = {};
  for (const [id, decision] of Object.entries(claims)) {
    if (applied[id] === decision) continue;
    kept[id] = decision;
  }
  return kept;
}

/**
 * Claims remembered from an explicit bulk acceptance in this wizard session.
 * They are submitted even when a later roster or input change removes the
 * proposal, so the server can reject the stale decision. A later manual
 * correction that changes the pair decision drops that claim.
 */
export function claimsForAcceptedOwnerReview(
  accepted: Readonly<Record<string, OwnerReviewBulkClaim>>,
  decisions: ManualResolutionDecisions
): Record<string, SubmittedPairRecommendation> {
  const recommendations: Record<string, SubmittedPairRecommendation> = {};
  for (const [id, decision] of Object.entries(accepted)) {
    if (decision !== "keep_left" && decision !== "keep_right") continue;
    if (decisions.pairs[id] !== decision) continue;
    recommendations[id] = {
      decision,
      basis: "more_complete",
      confidence: "owner_review",
    };
  }
  return recommendations;
}

type Compared = "both_empty" | "left_only" | "right_only" | "equal" | "conflict";

function blankToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed.length > 0 ? trimmed : null;
}

function fold(value: string | null | undefined): string | null {
  const trimmed = blankToNull(value);
  return trimmed ? trimmed.toLocaleLowerCase("hr") : null;
}

function compareValues(left: string | null, right: string | null): Compared {
  if (left == null && right == null) return "both_empty";
  if (left == null) return "right_only";
  if (right == null) return "left_only";
  return left === right ? "equal" : "conflict";
}

function nameKey(row: MappedImportValues): string | null {
  const first = fold(row.first_name);
  const last = fold(row.last_name);
  if (!first && !last) return null;
  return `${last ?? ""}|${first ?? ""}`;
}

function fullNameKey(row: MappedImportValues): string | null {
  const first = fold(row.first_name);
  const last = fold(row.last_name);
  if (!first || !last) return null;
  return `${last}|${first}`;
}

function canonicalDob(value: string | null | undefined): string | null {
  const normalized = normalizeDob(value);
  if (normalized == null || !/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return null;
  return normalized;
}

function oibKey(raw: string | null | undefined): string | null {
  const result = validateOib(raw);
  if (result.formatValid && result.normalized) return result.normalized;
  return null;
}

function phoneKey(raw: string | null | undefined): string | null {
  return normalizePhone(raw) ?? fold(raw);
}

function oibToken(raw: string | null | undefined): string | null {
  const result = validateOib(raw);
  if (!result.formatValid || !result.normalized) return null;
  return result.normalized;
}

function validOib(raw: string | null | undefined): string | null {
  const result = validateOib(raw);
  if (!result.checksumValid || !result.normalized) return null;
  return result.normalized;
}

function compareOib(
  left: MappedImportValues,
  right: MappedImportValues
): Compared {
  return compareValues(oibToken(left.oib), oibToken(right.oib));
}

type ComparedField = {
  material: boolean;
  identity: boolean;
  compared: Compared;
};

/**
 * Member-persistence and review fields. Family-contact email is not a source
 * column; shared-email disposition is applied later and is not compared here.
 * Parent text is review metadata only — it never creates a parent or Auth user.
 *
 * External code stays a source identifier. It is excluded from the identity
 * and material vetoes: a populated disagreement is owner review when name and
 * date of birth, or a checksum-valid OIB, already agree. A blank code is not
 * a conflict and can still make one row more complete.
 */
function comparedMemberFields(
  left: MappedImportValues,
  right: MappedImportValues
): ComparedField[] {
  return [
    {
      material: false,
      identity: false,
      compared: compareValues(
        normalizeExternalCode(left.external_code),
        normalizeExternalCode(right.external_code)
      ),
    },
    {
      material: true,
      identity: true,
      compared: compareValues(nameKey(left), nameKey(right)),
    },
    {
      material: false,
      identity: false,
      compared: compareValues(fold(left.parent_names_raw), fold(right.parent_names_raw)),
    },
    {
      material: true,
      identity: true,
      compared: compareValues(
        normalizeDob(left.date_of_birth),
        normalizeDob(right.date_of_birth)
      ),
    },
    {
      material: true,
      identity: false,
      compared: compareValues(fold(left.gender), fold(right.gender)),
    },
    { material: true, identity: true, compared: compareOib(left, right) },
    {
      material: false,
      identity: false,
      compared: compareValues(phoneKey(left.phone), phoneKey(right.phone)),
    },
    {
      material: false,
      identity: false,
      compared: compareValues(fold(left.address), fold(right.address)),
    },
    {
      material: true,
      identity: false,
      compared: compareValues(normalizeEmail(left.email), normalizeEmail(right.email)),
    },
  ];
}

/**
 * AUTO-SAFE only when identity is deterministic, one row is a strict superset
 * or the member fields are equivalent, and no populated value conflicts.
 * A blank never beats a populated value. Parent-text differences are review
 * metadata, not a silent merge and not a parent write.
 * Differing populated external codes are a conflict, so they take the owner
 * review branch and never receive an AUTO-SAFE recommendation.
 */
export function classifyDuplicatePairResolution(
  left: MappedImportValues,
  right: MappedImportValues
): PairResolution {
  const fields = comparedMemberFields(left, right);
  const materialConflict = fields.some(
    (field) => field.material && field.compared === "conflict"
  );
  const identityConflict = fields.some(
    (field) => field.identity && field.compared === "conflict"
  );
  const nonMaterialConflict = fields.some(
    (field) => !field.material && field.compared === "conflict"
  );
  const sameOib = (() => {
    const leftOib = validOib(left.oib);
    const rightOib = validOib(right.oib);
    return Boolean(leftOib && rightOib && leftOib === rightOib);
  })();
  const sameName = nameKey(left) != null && nameKey(left) === nameKey(right);
  const sameDob =
    normalizeDob(left.date_of_birth) != null &&
    normalizeDob(left.date_of_birth) === normalizeDob(right.date_of_birth);
  const strongIdentity = (sameOib || (sameName && sameDob)) && !identityConflict;

  if (!strongIdentity || materialConflict) {
    return { confidence: "manual_required", recommendation: null };
  }

  const leftOnly = fields.some((field) => field.compared === "left_only");
  const rightOnly = fields.some((field) => field.compared === "right_only");
  if (nonMaterialConflict || (leftOnly && rightOnly)) {
    return { confidence: "owner_review", recommendation: null };
  }
  if (leftOnly) {
    return {
      confidence: "auto_safe",
      recommendation: { decision: "keep_left", basis: "more_complete" },
    };
  }
  if (rightOnly) {
    return {
      confidence: "auto_safe",
      recommendation: { decision: "keep_right", basis: "more_complete" },
    };
  }
  return {
    confidence: "auto_safe",
    recommendation: { decision: "keep_left", basis: "equivalent" },
  };
}

/**
 * AUTO-SAFE keeper only. Owner-review and manual-required pairs return null
 * so a recommendation is never applied by itself.
 * Parent text is compared as written — token order is not normalized.
 */
export function recommendDuplicateKeeper(
  left: MappedImportValues,
  right: MappedImportValues
): PairRecommendation | null {
  const resolution = classifyDuplicatePairResolution(left, right);
  return resolution.confidence === "auto_safe" ? resolution.recommendation : null;
}

function peerRowNumber(match: DuplicateClassification["matches"][number]): number | null {
  return (
    match.evidence?.matchingRowNumber ??
    matchingRowNumberFromReasons(match.matchReasons)
  );
}

function matchLabelsBetween(
  classification: DuplicateClassification,
  otherRowNumber: number
): string[] {
  const labels: string[] = [];
  const add = (label: string) => {
    if (!labels.includes(label)) labels.push(label);
  };
  for (const match of classification.matches) {
    if (matchSourceKind(match) !== "within_file") continue;
    if (peerRowNumber(match) !== otherRowNumber) continue;
    const codes =
      match.evidence?.reasonCodes ??
      legacyTokensToReasonCodes(match.matchReasons);
    if (codes.includes("SAME_OIB")) add("Same OIB");
    if (codes.includes("SAME_EXTERNAL_CODE")) add("Same external code");
    if (codes.includes("SAME_NAME_DOB")) add("Same name and date of birth");
  }
  return labels;
}

function hasExistingMemberMatch(classification: DuplicateClassification): boolean {
  return classification.matches.some(
    (match) => matchSourceKind(match) === "existing_member"
  );
}

export function discoverWithinFileGroups(
  rows: readonly ImportRow[],
  classifications: readonly DuplicateClassification[],
  issuesByRow: ReadonlyMap<number, readonly ValidationIssue[]> = new Map()
): { pairs: WithinFilePair[]; clusters: WithinFileCluster[] } {
  const indexByRow = new Map<number, number>();
  rows.forEach((row, index) => indexByRow.set(row.rowNumber, index));

  const peers = classifications.map((classification) => {
    const set = new Set<number>();
    for (const match of classification.matches) {
      if (matchSourceKind(match) !== "within_file") continue;
      const peer = peerRowNumber(match);
      if (peer != null) set.add(peer);
    }
    return set;
  });

  const adjacent = new Map<number, Set<number>>();
  const ensure = (rowNumber: number) => {
    let set = adjacent.get(rowNumber);
    if (!set) {
      set = new Set();
      adjacent.set(rowNumber, set);
    }
    return set;
  };

  rows.forEach((row, index) => {
    peers[index]!.forEach((peer) => {
      const peerIndex = indexByRow.get(peer);
      if (peerIndex == null) return;
      if (!peers[peerIndex]!.has(row.rowNumber)) return;
      ensure(row.rowNumber).add(peer);
      ensure(peer).add(row.rowNumber);
    });
  });

  const seen = new Set<number>();
  const components: number[][] = [];
  Array.from(adjacent.keys()).forEach((start) => {
    if (seen.has(start)) return;
    const stack = [start];
    const component: number[] = [];
    seen.add(start);
    while (stack.length > 0) {
      const current = stack.pop()!;
      component.push(current);
      const neighbors = adjacent.get(current);
      if (neighbors) {
        neighbors.forEach((next) => {
          if (seen.has(next)) return;
          seen.add(next);
          stack.push(next);
        });
      }
    }
    component.sort((a, b) => a - b);
    components.push(component);
  });

  const rowByNumber = new Map(rows.map((row) => [row.rowNumber, row]));
  const classByNumber = new Map(
    rows.map((row, index) => [row.rowNumber, classifications[index]!])
  );

  const pairs: WithinFilePair[] = [];
  const clusters: WithinFileCluster[] = [];

  const pushPair = (leftRowNumber: number, rightRowNumber: number) => {
    const left = rowByNumber.get(leftRowNumber);
    const right = rowByNumber.get(rightRowNumber);
    if (!left || !right) return;
    const resolution = classifyDuplicatePairResolution(left.mapped, right.mapped);
    let confidence = resolution.confidence;
    let recommendation = resolution.recommendation;
    if (confidence === "auto_safe" && recommendation) {
      const keeperNumber =
        recommendation.decision === "keep_left" ? leftRowNumber : rightRowNumber;
      const keeperRow = rowByNumber.get(keeperNumber);
      const keeperClass = classByNumber.get(keeperNumber);
      const keeperIssues = issuesByRow.get(keeperNumber) ?? keeperRow?.issues ?? [];
      if (
        !keeperRow ||
        !keeperClass ||
        !isKeeperImportable(keeperClass, keeperIssues, keeperRow.mapped)
      ) {
        confidence = "manual_required";
        recommendation = null;
      }
    }
    pairs.push({
      id: `${leftRowNumber}-${rightRowNumber}`,
      leftRowNumber,
      rightRowNumber,
      matchLabels: mergeLabels(
        matchLabelsBetween(classByNumber.get(leftRowNumber)!, rightRowNumber),
        matchLabelsBetween(classByNumber.get(rightRowNumber)!, leftRowNumber)
      ),
      confidence,
      recommendation,
      ownerReviewProposal: null,
    });
  };

  for (const component of components) {
    if (component.length > 2) {
      clusters.push({
        id: `cluster:${component.join("-")}`,
        rowNumbers: component,
        importableRowNumber: null,
      });
      continue;
    }
    if (component.length !== 2) continue;
    pushPair(component[0]!, component[1]!);
  }

  // Invalid rows never record within-file matches. Attach those one-way
  // peers per valid row, without merging two valid rows through a shared
  // invalid row. A single invalid peer stays a pair. Several invalid peers
  // stay one group whose only keepable row is the valid one.
  rows.forEach((row, index) => {
    if (adjacent.has(row.rowNumber)) return;
    const invalidPeers: number[] = [];
    peers[index]!.forEach((peer) => {
      const peerIndex = indexByRow.get(peer);
      if (peerIndex == null) return;
      if (peers[peerIndex]!.has(row.rowNumber)) return;
      if (classifications[peerIndex]?.class !== "INVALID") return;
      invalidPeers.push(peer);
    });
    if (invalidPeers.length === 0) return;
    invalidPeers.sort((a, b) => a - b);
    if (invalidPeers.length === 1) {
      const peer = invalidPeers[0]!;
      pushPair(Math.min(row.rowNumber, peer), Math.max(row.rowNumber, peer));
      return;
    }
    const rowNumbers = [row.rowNumber, ...invalidPeers].sort((a, b) => a - b);
    clusters.push({
      id: `cluster:${rowNumbers.join("-")}`,
      rowNumbers,
      importableRowNumber: row.rowNumber,
    });
  });

  pairs.sort((a, b) => a.leftRowNumber - b.leftRowNumber || a.rightRowNumber - b.rightRowNumber);
  clusters.sort((a, b) => a.rowNumbers[0]! - b.rowNumbers[0]!);
  return { pairs, clusters };
}

function mergeLabels(left: readonly string[], right: readonly string[]): string[] {
  const labels = [...left];
  for (const label of right) {
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

/** Decimal row-number key with no leading zeros or numeric coercion. */
function canonicalRowNumberKey(key: string): number | null {
  if (!/^[1-9]\d*$/.test(key)) return null;
  const rowNumber = Number(key);
  if (!Number.isSafeInteger(rowNumber) || String(rowNumber) !== key) return null;
  return rowNumber;
}

function claimsInclusion(
  row: ImportRow,
  decision: OwnerRowDecision | undefined
): boolean {
  if (!decision) return row.selected === true;
  if (decision.status === "include_as_member") return true;
  return false;
}

function isKeeperImportable(
  classification: DuplicateClassification,
  serverIssues: readonly ValidationIssue[],
  mapped: MappedImportValues
): boolean {
  if (classification.class !== "POSSIBLE_DUPLICATE") return false;
  if (hasExistingMemberMatch(classification)) return false;
  if (serverIssues.some((issue) => issue.severity === "error")) return false;
  return Boolean(blankToNull(mapped.first_name) && blankToNull(mapped.last_name));
}

function externalCodeCollidesWithExistingMember(
  mapped: MappedImportValues,
  existingMembers: readonly ExistingMemberCandidate[]
): boolean {
  const code = normalizeExternalCode(mapped.external_code);
  if (code == null) return false;
  return existingMembers.some(
    (member) => normalizeExternalCode(member.external_code) === code
  );
}

function externalCodeCollisionReason(rowNumber: number): string {
  return `Row ${rowNumber} external code already belongs to an existing club member. That code is not overwritten.`;
}

function oibProposalCompared(
  left: MappedImportValues,
  right: MappedImportValues
): Compared {
  const leftText = blankToNull(left.oib);
  const rightText = blankToNull(right.oib);
  if (leftText != null && validOib(left.oib) == null) return "conflict";
  if (rightText != null && validOib(right.oib) == null) return "conflict";
  return compareValues(validOib(left.oib), validOib(right.oib));
}

function ownerReviewFieldComparisons(
  left: MappedImportValues,
  right: MappedImportValues
): Array<{ label: string; compared: Compared }> {
  return [
    {
      label: "Member name",
      compared: compareValues(fullNameKey(left), fullNameKey(right)),
    },
    {
      label: "Parent text",
      compared: compareValues(fold(left.parent_names_raw), fold(right.parent_names_raw)),
    },
    {
      label: "Date of birth",
      compared: compareValues(
        canonicalDob(left.date_of_birth),
        canonicalDob(right.date_of_birth)
      ),
    },
    {
      label: "Gender",
      compared: compareValues(fold(left.gender), fold(right.gender)),
    },
    { label: "OIB", compared: oibProposalCompared(left, right) },
    {
      label: "Phone",
      compared: compareValues(phoneKey(left.phone), phoneKey(right.phone)),
    },
    {
      label: "Address",
      compared: compareValues(fold(left.address), fold(right.address)),
    },
    {
      label: "Email",
      compared: compareValues(normalizeEmail(left.email), normalizeEmail(right.email)),
    },
  ];
}

function rowBlocksOwnerReviewProposal(
  entry: ClassifiedRow,
  existingMembers: readonly ExistingMemberCandidate[]
): boolean {
  if (entry.classification.class !== "POSSIBLE_DUPLICATE") return true;
  if (hasExistingMemberMatch(entry.classification)) return true;
  if (entry.issues.some((issue) => issue.severity === "error")) return true;
  if (externalCodeCollidesWithExistingMember(entry.row.mapped, existingMembers)) {
    return true;
  }
  return !blankToNull(entry.row.mapped.first_name) || !blankToNull(entry.row.mapped.last_name);
}

/**
 * Owner-review keeper proposal. Requires a full name, a real date of birth,
 * no populated conflict except the two external codes, and a strict superset
 * on every other member field. The excluded code is named and is not merged.
 */
function buildOwnerReviewProposal(
  pair: Pick<WithinFilePair, "leftRowNumber" | "rightRowNumber">,
  left: ClassifiedRow,
  right: ClassifiedRow,
  existingMembers: readonly ExistingMemberCandidate[]
): OwnerReviewProposal | null {
  if (
    rowBlocksOwnerReviewProposal(left, existingMembers) ||
    rowBlocksOwnerReviewProposal(right, existingMembers)
  ) {
    return null;
  }
  const leftMapped = left.row.mapped;
  const rightMapped = right.row.mapped;
  const leftName = fullNameKey(leftMapped);
  const rightName = fullNameKey(rightMapped);
  if (leftName == null || leftName !== rightName) return null;
  const leftDob = canonicalDob(leftMapped.date_of_birth);
  const rightDob = canonicalDob(rightMapped.date_of_birth);
  if (leftDob == null || leftDob !== rightDob) return null;

  const leftCode = normalizeExternalCode(leftMapped.external_code);
  const rightCode = normalizeExternalCode(rightMapped.external_code);
  if (leftCode == null || rightCode == null || leftCode === rightCode) return null;

  const fields = ownerReviewFieldComparisons(leftMapped, rightMapped);
  if (fields.some((field) => field.compared === "conflict")) return null;
  const leftOnly = fields.filter((field) => field.compared === "left_only");
  const rightOnly = fields.filter((field) => field.compared === "right_only");
  if (leftOnly.length > 0 && rightOnly.length > 0) return null;
  if (leftOnly.length === 0 && rightOnly.length === 0) return null;

  const decision = leftOnly.length > 0 ? "keep_left" : "keep_right";
  const keeperRowNumber =
    decision === "keep_left" ? pair.leftRowNumber : pair.rightRowNumber;
  const excludedRowNumber =
    decision === "keep_left" ? pair.rightRowNumber : pair.leftRowNumber;
  const extras = decision === "keep_left" ? leftOnly : rightOnly;
  const extraLabels = extras.map((field) => field.label).join(", ");
  return {
    decision,
    basis: "more_complete",
    keeperRowNumber,
    excludedRowNumber,
    leftExternalCode: leftCode,
    rightExternalCode: rightCode,
    externalCodesDiffer: true,
    identitySummary:
      "Same normalized full name and date of birth. Populated OIB, gender, and email do not conflict.",
    completenessSummary: `Keeper row ${keeperRowNumber} also has ${extraLabels}.`,
    differences: [
      `External codes differ: row ${pair.leftRowNumber} is ${leftCode}, row ${pair.rightRowNumber} is ${rightCode}. Only the keeper code is retained.`,
    ],
    reason:
      "The keeper row includes every populated member field from the other row. The excluded external code is shown here and is not imported or merged.",
  };
}

function attachOwnerReviewProposals(
  pairs: readonly WithinFilePair[],
  classByNumber: ReadonlyMap<number, ClassifiedRow>,
  existingMembers: readonly ExistingMemberCandidate[]
): WithinFilePair[] {
  return pairs.map((pair) => {
    if (pair.confidence !== "owner_review") {
      return { ...pair, ownerReviewProposal: null };
    }
    const left = classByNumber.get(pair.leftRowNumber);
    const right = classByNumber.get(pair.rightRowNumber);
    return {
      ...pair,
      ownerReviewProposal:
        left && right
          ? buildOwnerReviewProposal(pair, left, right, existingMembers)
          : null,
    };
  });
}

type ClassifiedRow = {
  row: ImportRow;
  classification: DuplicateClassification;
  issues: ValidationIssue[];
};

function classifySubmittedRows(
  rows: readonly ImportRow[],
  existingMembers: readonly ExistingMemberCandidate[]
): ClassifiedRow[] {
  const inputs = rows.map((row) => {
    const issues = validateMappedRow(row.mapped).issues;
    return {
      ...row.mapped,
      issues,
      rowNumber: row.rowNumber,
    };
  });
  const classifications = classifyImportRows([...inputs], [...existingMembers]);
  return rows.map((row, index) => ({
    row,
    classification: classifications[index]!,
    issues: inputs[index]!.issues ?? [],
  }));
}

function publicMessageFor(
  rejected: boolean,
  confirmBlocked: boolean,
  rejectionReasons: string[],
  blockReasons: string[]
): string {
  if (rejected) {
    return (
      rejectionReasons[0] ??
      "Rejected manipulated import state. Dry-run was not run."
    );
  }
  if (confirmBlocked) {
    return (
      blockReasons[0] ??
      "Confirm is blocked until every duplicate pair has an explicit owner decision."
    );
  }
  return "Manual resolution accepted. Dry-run may assemble a member payload.";
}

const OUTCOME_RANK: Record<RowResolutionOutcome, number> = {
  needs_manual_review: 6,
  included_keeper: 5,
  included_new: 5,
  excluded_non_member: 4,
  invalid: 3,
  excluded_confirmed: 3,
  excluded_possible: 3,
  excluded_duplicate: 2,
  unselected_new: 1,
};

function mergeResolutionOutcomes(
  items: ReadonlyArray<{ rowNumber: number; outcome: RowResolutionOutcome }>
): Array<{ rowNumber: number; outcome: RowResolutionOutcome }> {
  const byRow = new Map<number, RowResolutionOutcome>();
  items.forEach((item) => {
    const previous = byRow.get(item.rowNumber);
    if (previous == null || OUTCOME_RANK[item.outcome] > OUTCOME_RANK[previous]) {
      byRow.set(item.rowNumber, item.outcome);
    }
  });
  return Array.from(byRow.keys())
    .sort((a, b) => a - b)
    .map((rowNumber) => ({ rowNumber, outcome: byRow.get(rowNumber)! }));
}

function bump(counts: ResolutionCounts, outcome: RowResolutionOutcome): void {
  switch (outcome) {
    case "included_new":
      counts.includedNewCandidates += 1;
      counts.finalMemberCandidateCount += 1;
      break;
    case "included_keeper":
      counts.includedResolvedDuplicateKeepers += 1;
      counts.finalMemberCandidateCount += 1;
      break;
    case "excluded_duplicate":
      counts.excludedDuplicateRows += 1;
      break;
    case "excluded_non_member":
      counts.excludedNonMemberRows += 1;
      break;
    case "needs_manual_review":
      counts.needsManualReview += 1;
      break;
    case "invalid":
      counts.invalid += 1;
      break;
    case "excluded_confirmed":
      counts.excludedConfirmedMatches += 1;
      break;
    case "excluded_possible":
      counts.excludedUnresolvedMatches += 1;
      break;
    case "unselected_new":
      break;
    default: {
      const _exhaustive: never = outcome;
      void _exhaustive;
    }
  }
}

export function assessManualResolution(
  rows: readonly ImportRow[],
  decisions: ManualResolutionDecisions,
  existingMembers: readonly ExistingMemberCandidate[] = [],
  recommendations: Readonly<Record<string, SubmittedPairRecommendation>> = {}
): ManualResolutionAssessment {
  const rejectionReasons: string[] = [];
  const blockReasons: string[] = [];
  const counts: ResolutionCounts = { ...EMPTY_COUNTS };
  const outcomes: ManualResolutionAssessment["outcomes"] = [];
  const admitted: number[] = [];

  const seen = new Set<number>();
  for (const row of rows) {
    if (!Number.isInteger(row.rowNumber) || row.rowNumber <= 0) {
      rejectionReasons.push(
        "Rejected manipulated import state: a source row number is invalid."
      );
      continue;
    }
    if (seen.has(row.rowNumber)) {
      rejectionReasons.push(
        "Rejected manipulated import state: duplicate source row numbers."
      );
    }
    seen.add(row.rowNumber);
    if (row.parentPlan?.willCreateAuthUser !== false) {
      rejectionReasons.push(
        "Rejected manipulated import state: parent or Auth write was requested."
      );
    } else if (PARENT_WRITE_STATUSES.has(row.parentPlan.status)) {
      rejectionReasons.push(
        "Rejected manipulated import state: parent or Auth write was requested."
      );
    }
  }

  for (const [key, decision] of Object.entries(decisions.rows)) {
    const rowNumber = canonicalRowNumberKey(key);
    if (rowNumber == null || !seen.has(rowNumber) || !OWNER_ROW_STATUSES.has(decision?.status)) {
      rejectionReasons.push(
        "Rejected manipulated import state: unknown manual-resolution decision."
      );
      continue;
    }
    if (decision.note != null && !NON_MEMBER_NOTES.has(decision.note)) {
      rejectionReasons.push(
        "Rejected manipulated import state: unknown manual-resolution decision."
      );
    }
    if (decision.note != null && decision.status !== "exclude_non_member") {
      rejectionReasons.push(
        "Rejected manipulated import state: unknown manual-resolution decision."
      );
    }
  }

  const classified = classifySubmittedRows(rows, existingMembers);
  const issuesByRow = new Map(
    classified.map((entry) => [entry.row.rowNumber, entry.issues] as const)
  );
  const classByNumber = new Map(
    classified.map((entry) => [entry.row.rowNumber, entry])
  );
  const discovered = discoverWithinFileGroups(
    rows,
    classified.map((entry) => entry.classification),
    issuesByRow
  );
  const pairs = attachOwnerReviewProposals(
    discovered.pairs,
    classByNumber,
    existingMembers
  );
  const clusters = discovered.clusters;
  const pairIds = new Set(pairs.map((pair) => pair.id));
  const clusterIds = new Set(clusters.map((cluster) => cluster.id));

  for (const id of Object.keys(decisions.pairs)) {
    if (!pairIds.has(id) || !PAIR_DECISIONS.has(decisions.pairs[id]!)) {
      rejectionReasons.push(
        "Rejected manipulated import state: unknown manual-resolution decision."
      );
    }
  }
  for (const id of Object.keys(decisions.clusters)) {
    if (!clusterIds.has(id) || !CLUSTER_DECISIONS.has(decisions.clusters[id]!)) {
      rejectionReasons.push(
        "Rejected manipulated import state: unknown manual-resolution decision."
      );
    }
  }

  for (const [id, claim] of Object.entries(recommendations)) {
    const pair = pairs.find((item) => item.id === id);
    const decisionMatches = decisions.pairs[id] === claim?.decision;
    const autoSafeMatch =
      claim?.confidence === "auto_safe" &&
      (claim.basis === "more_complete" || claim.basis === "equivalent") &&
      pair != null &&
      pair.confidence === "auto_safe" &&
      pair.recommendation != null &&
      pair.recommendation.decision === claim.decision &&
      pair.recommendation.basis === claim.basis &&
      decisionMatches;
    const ownerReviewMatch =
      claim?.confidence === "owner_review" &&
      claim.basis === "more_complete" &&
      pair != null &&
      pair.confidence === "owner_review" &&
      pair.ownerReviewProposal != null &&
      pair.ownerReviewProposal.decision === claim.decision &&
      pair.ownerReviewProposal.basis === "more_complete" &&
      decisionMatches;
    if (!autoSafeMatch && !ownerReviewMatch) {
      rejectionReasons.push(
        "Rejected manipulated import state: duplicate recommendation does not match server evidence."
      );
    }
  }

  const inGroup = new Set<number>();

  const considerClaim = (row: ImportRow, allowed: boolean) => {
    const decision = decisions.rows[String(row.rowNumber)];
    if (!allowed && claimsInclusion(row, decision)) {
      rejectionReasons.push(
        "Rejected manipulated import state: a row that must stay excluded was marked included."
      );
    }
  };

  for (const pair of pairs) {
    inGroup.add(pair.leftRowNumber);
    inGroup.add(pair.rightRowNumber);
    const left = classByNumber.get(pair.leftRowNumber);
    const right = classByNumber.get(pair.rightRowNumber);
    if (!left || !right) continue;
    const decision = decisions.pairs[pair.id];
    const terminal =
      decision === "keep_left" ||
      decision === "keep_right" ||
      decision === "exclude_both";

    if (!terminal) {
      blockReasons.push(
        decision === "needs_manual_review"
          ? `Pair ${pair.leftRowNumber}/${pair.rightRowNumber} is marked needs manual review.`
          : `Pair ${pair.leftRowNumber}/${pair.rightRowNumber} has no explicit owner decision.`
      );
      considerClaim(left.row, false);
      considerClaim(right.row, false);
      outcomes.push(
        { rowNumber: pair.leftRowNumber, outcome: "needs_manual_review" },
        { rowNumber: pair.rightRowNumber, outcome: "needs_manual_review" }
      );
      continue;
    }

    if (decision === "exclude_both") {
      considerClaim(left.row, false);
      considerClaim(right.row, false);
      outcomes.push(
        { rowNumber: pair.leftRowNumber, outcome: "excluded_duplicate" },
        { rowNumber: pair.rightRowNumber, outcome: "excluded_duplicate" }
      );
      continue;
    }

    const keepLeft = decision === "keep_left";
    const keeper = keepLeft ? left : right;
    const loser = keepLeft ? right : left;
    considerClaim(loser.row, false);

    const keeperDecision = decisions.rows[String(keeper.row.rowNumber)];
    const keeperStatus = keeperDecision?.status;
    if (keeperStatus === "needs_manual_review") {
      blockReasons.push(
        `Row ${keeper.row.rowNumber} is marked needs manual review.`
      );
      outcomes.push(
        { rowNumber: keeper.row.rowNumber, outcome: "needs_manual_review" },
        { rowNumber: loser.row.rowNumber, outcome: "excluded_duplicate" }
      );
      continue;
    }
    if (keeperStatus === "exclude_non_member") {
      considerClaim(keeper.row, false);
      outcomes.push(
        { rowNumber: keeper.row.rowNumber, outcome: "excluded_non_member" },
        { rowNumber: loser.row.rowNumber, outcome: "excluded_duplicate" }
      );
      continue;
    }
    if (keeperStatus === "exclude_as_duplicate") {
      considerClaim(keeper.row, false);
      outcomes.push(
        { rowNumber: keeper.row.rowNumber, outcome: "excluded_duplicate" },
        { rowNumber: loser.row.rowNumber, outcome: "excluded_duplicate" }
      );
      continue;
    }

    if (
      externalCodeCollidesWithExistingMember(keeper.row.mapped, existingMembers)
    ) {
      rejectionReasons.push(externalCodeCollisionReason(keeper.row.rowNumber));
      considerClaim(keeper.row, false);
      outcomes.push(
        { rowNumber: keeper.row.rowNumber, outcome: "excluded_confirmed" },
        { rowNumber: loser.row.rowNumber, outcome: "excluded_duplicate" }
      );
      continue;
    }

    const allowed = isKeeperImportable(
      keeper.classification,
      keeper.issues,
      keeper.row.mapped
    );
    if (!allowed) {
      blockReasons.push(
        `Pair ${pair.leftRowNumber}/${pair.rightRowNumber} keeper row ${keeper.row.rowNumber} stays excluded (confirmed match, invalid, or existing-member match). Choose exclude both.`
      );
      considerClaim(keeper.row, false);
      const blockedOutcome: RowResolutionOutcome =
        keeper.classification.class === "EXACT_MATCH" ||
        hasExistingMemberMatch(keeper.classification)
          ? "excluded_confirmed"
          : keeper.classification.class === "INVALID"
            ? "invalid"
            : "excluded_possible";
      outcomes.push(
        { rowNumber: keeper.row.rowNumber, outcome: blockedOutcome },
        { rowNumber: loser.row.rowNumber, outcome: "excluded_duplicate" }
      );
      continue;
    }

    admitted.push(keeper.row.rowNumber);
    outcomes.push(
      { rowNumber: keeper.row.rowNumber, outcome: "included_keeper" },
      { rowNumber: loser.row.rowNumber, outcome: "excluded_duplicate" }
    );
  }

  for (const cluster of clusters) {
    for (const rowNumber of cluster.rowNumbers) inGroup.add(rowNumber);
    const decision = decisions.clusters[cluster.id];
    const rowsInCluster = cluster.rowNumbers
      .map((rowNumber) => classByNumber.get(rowNumber)?.row)
      .filter((row): row is ImportRow => Boolean(row));
    if (decision === "keep_importable") {
      const keeperNumber = cluster.importableRowNumber;
      const keeper =
        keeperNumber == null ? undefined : classByNumber.get(keeperNumber);
      if (
        keeperNumber == null ||
        !keeper ||
        !cluster.rowNumbers.includes(keeperNumber)
      ) {
        rejectionReasons.push(
          "Rejected manipulated import state: unknown manual-resolution decision."
        );
        for (const row of rowsInCluster) considerClaim(row, false);
        for (const rowNumber of cluster.rowNumbers) {
          outcomes.push({ rowNumber, outcome: "needs_manual_review" });
        }
        continue;
      }
      for (const row of rowsInCluster) {
        if (row.rowNumber !== keeperNumber) considerClaim(row, false);
      }
      const excludeRest = () => {
        for (const rowNumber of cluster.rowNumbers) {
          if (rowNumber === keeperNumber) continue;
          outcomes.push({ rowNumber, outcome: "excluded_duplicate" });
        }
      };
      const keeperStatus = decisions.rows[String(keeperNumber)]?.status;
      if (keeperStatus === "needs_manual_review") {
        blockReasons.push(`Row ${keeperNumber} is marked needs manual review.`);
        outcomes.push({ rowNumber: keeperNumber, outcome: "needs_manual_review" });
        excludeRest();
        continue;
      }
      if (keeperStatus === "exclude_non_member") {
        considerClaim(keeper.row, false);
        outcomes.push({
          rowNumber: keeperNumber,
          outcome: "excluded_non_member",
        });
        excludeRest();
        continue;
      }
      if (keeperStatus === "exclude_as_duplicate") {
        considerClaim(keeper.row, false);
        for (const rowNumber of cluster.rowNumbers) {
          outcomes.push({ rowNumber, outcome: "excluded_duplicate" });
        }
        continue;
      }
      if (
        externalCodeCollidesWithExistingMember(keeper.row.mapped, existingMembers)
      ) {
        rejectionReasons.push(externalCodeCollisionReason(keeperNumber));
        considerClaim(keeper.row, false);
        outcomes.push({ rowNumber: keeperNumber, outcome: "excluded_confirmed" });
        excludeRest();
        continue;
      }
      const allowed = isKeeperImportable(
        keeper.classification,
        keeper.issues,
        keeper.row.mapped
      );
      if (!allowed) {
        blockReasons.push(
          `Duplicate group ${cluster.rowNumbers.join("/")} keeper row ${keeperNumber} stays excluded (confirmed match, invalid, or existing-member match). Exclude the group.`
        );
        considerClaim(keeper.row, false);
        const blockedOutcome: RowResolutionOutcome =
          keeper.classification.class === "EXACT_MATCH" ||
          hasExistingMemberMatch(keeper.classification)
            ? "excluded_confirmed"
            : keeper.classification.class === "INVALID"
              ? "invalid"
              : "excluded_possible";
        outcomes.push({ rowNumber: keeperNumber, outcome: blockedOutcome });
        excludeRest();
        continue;
      }
      admitted.push(keeperNumber);
      outcomes.push({ rowNumber: keeperNumber, outcome: "included_keeper" });
      excludeRest();
      continue;
    }
    if (decision !== "exclude_all") {
      blockReasons.push(
        `Duplicate group ${cluster.rowNumbers.join("/")} needs an explicit owner decision. Exclude the whole group, or mark it needs manual review.`
      );
      for (const row of rowsInCluster) considerClaim(row, false);
      for (const rowNumber of cluster.rowNumbers) {
        outcomes.push({ rowNumber, outcome: "needs_manual_review" });
      }
      continue;
    }
    for (const row of rowsInCluster) considerClaim(row, false);
    for (const rowNumber of cluster.rowNumbers) {
      outcomes.push({ rowNumber, outcome: "excluded_duplicate" });
    }
  }

  for (const entry of classified) {
    if (inGroup.has(entry.row.rowNumber)) continue;
    const decision = decisions.rows[String(entry.row.rowNumber)];
    const status = decision?.status;
    const cls = entry.classification.class;
    const approvedNew = isMemberImportRowEligible({
      duplicateClass: cls,
      plannedAction: entry.classification.plannedAction,
      issues: entry.issues,
    });

    if (!approvedNew) {
      considerClaim(entry.row, false);
      const outcome: RowResolutionOutcome =
        cls === "INVALID" || entry.issues.some((issue) => issue.severity === "error")
          ? "invalid"
          : cls === "EXACT_MATCH"
            ? "excluded_confirmed"
            : "excluded_possible";
      outcomes.push({ rowNumber: entry.row.rowNumber, outcome });
      continue;
    }

    if (status === "needs_manual_review") {
      blockReasons.push(`Row ${entry.row.rowNumber} is marked needs manual review.`);
      outcomes.push({
        rowNumber: entry.row.rowNumber,
        outcome: "needs_manual_review",
      });
      continue;
    }
    if (status === "exclude_non_member") {
      outcomes.push({
        rowNumber: entry.row.rowNumber,
        outcome: "excluded_non_member",
      });
      continue;
    }
    if (status === "exclude_as_duplicate") {
      outcomes.push({
        rowNumber: entry.row.rowNumber,
        outcome: "excluded_duplicate",
      });
      continue;
    }
    if (status === "include_as_member" || entry.row.selected) {
      admitted.push(entry.row.rowNumber);
      outcomes.push({ rowNumber: entry.row.rowNumber, outcome: "included_new" });
      continue;
    }
    outcomes.push({ rowNumber: entry.row.rowNumber, outcome: "unselected_new" });
  }

  const mergedOutcomes = mergeResolutionOutcomes(outcomes);
  for (const outcome of mergedOutcomes) bump(counts, outcome.outcome);

  const rejected = rejectionReasons.length > 0;
  const confirmBlocked = blockReasons.length > 0;
  const admitPayload = !rejected && !confirmBlocked;
  const uniqueAdmitted = Array.from(new Set(admitted)).sort((a, b) => a - b);

  if (rejected || confirmBlocked) {
    // Counts stay visible. The payload itself stays empty.
  }

  return {
    rejected,
    confirmBlocked,
    admitPayload,
    publicMessage: publicMessageFor(
      rejected,
      confirmBlocked,
      rejectionReasons,
      blockReasons
    ),
    blockReasons,
    rejectionReasons,
    counts,
    pairs,
    clusters,
    admittedRowNumbers: admitPayload ? uniqueAdmitted : [],
    outcomes: mergedOutcomes,
  };
}

/**
 * Server-stamped copies for dry-run planning.
 * duplicateClass NEW is applied only after assessManualResolution admitted
 * the row. Callers must not pass client rows straight to persist.
 * Parent plans are recomputed and stay non-writing.
 * Email disposition counts every submitted row except a non-admitted
 * duplicate of an admitted person who carries that same address. A different
 * unselected, excluded, invalid, or matched person still makes a shared
 * address family_contact.
 */
function identityKeys(mapped: MappedImportValues): string[] {
  const keys: string[] = [];
  const oib = oibKey(mapped.oib);
  const code = normalizeExternalCode(mapped.external_code);
  const first = fold(mapped.first_name);
  const last = fold(mapped.last_name);
  const dob = normalizeDob(mapped.date_of_birth);
  if (oib) keys.push(`oib:${oib}`);
  if (code) keys.push(`code:${code}`);
  if (first && last && dob) keys.push(`namedob:${last}|${first}|${dob}`);
  return keys;
}

function samePersonEmailCopy(
  row: ImportRow,
  admittedRows: readonly ImportRow[]
): boolean {
  const email = normalizeEmail(row.mapped.email);
  if (!email) return false;
  const keys = identityKeys(row.mapped);
  if (keys.length === 0) return false;
  return admittedRows.some((keeper) => {
    if (normalizeEmail(keeper.mapped.email) !== email) return false;
    const keeperKeys = identityKeys(keeper.mapped);
    return keys.some((key) => keeperKeys.includes(key));
  });
}

export function materializeAdmittedImportRows(
  rows: readonly ImportRow[],
  admittedRowNumbers: readonly number[]
): ImportRow[] {
  const wanted = new Set(admittedRowNumbers);
  const admittedRows = rows.filter((row) => wanted.has(row.rowNumber));
  const shareRows = rows.filter(
    (row) => wanted.has(row.rowNumber) || !samePersonEmailCopy(row, admittedRows)
  );
  const dispositions = classifyEmailDispositions(
    shareRows.map((row) => ({
      rowNumber: row.rowNumber,
      email: row.mapped.email,
    }))
  );
  const dispositionByRow = new Map(
    shareRows.map((row, index) => [row.rowNumber, dispositions[index]!])
  );

  return admittedRows.map((row) => {
    const assignment = dispositionByRow.get(row.rowNumber)!;
    const emailDisposition = toRowEmailDisposition(assignment);
    const fieldIssues = validateMappedRow(row.mapped).issues;
    const parentPlan = planParentImport(
      row.mapped.parent_names_raw,
      row.mapped.email,
      row.mapped.phone,
      {
        familyContactHint:
          assignment.disposition === "family_contact"
            ? assignment.normalizedEmail
            : null,
      }
    );
    return {
      ...row,
      issues: [...fieldIssues, ...emailDispositionIssues(assignment)],
      duplicateClass: "NEW" as const,
      plannedAction: "import_as_new" as const,
      selected: true,
      parentPlan,
      emailDisposition,
    };
  });
}

export function prepareResolvedMemberPayload(params: {
  rows: readonly ImportRow[];
  decisions: ManualResolutionDecisions;
  existingMembers?: readonly ExistingMemberCandidate[];
  recommendations?: Readonly<Record<string, SubmittedPairRecommendation>>;
}): {
  assessment: ManualResolutionAssessment;
  rows: ImportRow[];
} {
  const assessment = assessManualResolution(
    params.rows,
    params.decisions,
    params.existingMembers ?? [],
    params.recommendations ?? {}
  );
  if (!assessment.admitPayload) {
    return { assessment, rows: [] };
  }
  return {
    assessment,
    rows: materializeAdmittedImportRows(
      params.rows,
      assessment.admittedRowNumbers
    ),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOwnerDecision(value: unknown): OwnerRowDecision | null {
  if (!isRecord(value)) return null;
  if (typeof value.status !== "string" || !OWNER_ROW_STATUSES.has(value.status as OwnerRowStatus)) {
    return null;
  }
  if (value.note != null && (typeof value.note !== "string" || !NON_MEMBER_NOTES.has(value.note as NonMemberNote))) {
    return null;
  }
  const note = value.note == null ? null : (value.note as NonMemberNote);
  return { status: value.status as OwnerRowStatus, note };
}

function parseMapped(value: unknown): MappedImportValues | null {
  if (!isRecord(value)) return null;
  const text = (key: keyof MappedImportValues): string | null => {
    const raw = value[key];
    if (raw == null) return null;
    if (typeof raw !== "string") return null;
    return raw;
  };
  return {
    external_code: text("external_code"),
    first_name: text("first_name"),
    last_name: text("last_name"),
    parent_names_raw: text("parent_names_raw"),
    date_of_birth: text("date_of_birth"),
    gender: text("gender"),
    oib: text("oib"),
    phone: text("phone"),
    address: text("address"),
    email: text("email"),
    nameParse: null,
  };
}

const SOURCE_VALUE_LIMIT = 500;

/**
 * The workbook cells are the import. A client mapping can omit or swap the
 * member-code and name columns; the server reapplies header detection to the
 * submitted source cells before any allowlist or RPC decision.
 * Empty source keeps the client mapping so older payloads still parse.
 */
export function realignImportRowFromSource(row: ImportRow): ImportRow {
  const headers = boundImportHeaders(Object.keys(row.source)).headers;
  if (headers.length === 0) return row;
  const mapping = suggestColumnMapping(headers);
  if (!mapping.first_name && !mapping.last_name && !mapping.external_code) {
    return row;
  }
  const derived = applyColumnMapping(row.source, mapping);
  const mapped = { ...row.mapped };
  if (mapping.first_name || mapping.last_name) {
    mapped.first_name = derived.first_name;
    mapped.last_name = derived.last_name;
    mapped.nameParse = derived.nameParse;
  }
  if (mapping.external_code) mapped.external_code = derived.external_code;
  const secondary = [
    "parent_names_raw",
    "date_of_birth",
    "gender",
    "oib",
    "phone",
    "address",
    "email",
  ] as const;
  for (const field of secondary) {
    if (mapping[field]) mapped[field] = derived[field];
  }
  return { ...row, mapped };
}

function parseSourceCells(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const keys = Object.keys(value);
  const bounded = boundImportHeaders(keys);
  const source: Record<string, string> = {};
  let keptIndex = 0;
  for (let i = 0; i < keys.length; i += 1) {
    if (!bounded.kept[i]) continue;
    const header = bounded.headers[keptIndex]!;
    keptIndex += 1;
    const raw = value[keys[i]!];
    if (typeof raw !== "string" || raw.length > SOURCE_VALUE_LIMIT) continue;
    source[header] = raw;
  }
  return source;
}

function parseSubmittedRow(value: unknown): ImportRow | null {
  if (!isRecord(value)) return null;
  if (typeof value.rowNumber !== "number" || !Number.isInteger(value.rowNumber)) {
    return null;
  }
  const mapped = parseMapped(value.mapped);
  if (!mapped) return null;
  if (!isRecord(value.parentPlan)) return null;
  if (value.parentPlan.willCreateAuthUser !== false) return null;
  const status = value.parentPlan.status;
  if (
    status !== "none" &&
    status !== "deferred" &&
    status !== "review" &&
    status !== "link_existing" &&
    status !== "create_candidate"
  ) {
    return null;
  }
  const selected = value.selected === true;
  return realignImportRowFromSource({
    rowNumber: value.rowNumber,
    source: parseSourceCells(value.source),
    mapped,
    issues: [],
    duplicateClass: "NEW",
    matches: [],
    plannedAction: "import_as_new",
    parentPlan: {
      raw: typeof value.parentPlan.raw === "string" ? value.parentPlan.raw : null,
      status,
      note: typeof value.parentPlan.note === "string" ? value.parentPlan.note : "",
      willCreateAuthUser: false,
    },
    schemaUnsupported: [],
    selected,
  });
}

function parseSubmittedRecommendation(
  value: unknown
): SubmittedPairRecommendation | null {
  if (!isRecord(value)) return null;
  if (value.decision !== "keep_left" && value.decision !== "keep_right") return null;
  if (value.confidence === "owner_review") {
    if (value.basis !== "more_complete") return null;
    return {
      decision: value.decision,
      basis: "more_complete",
      confidence: "owner_review",
    };
  }
  if (value.confidence !== "auto_safe") return null;
  if (value.basis !== "more_complete" && value.basis !== "equivalent") return null;
  return {
    decision: value.decision,
    basis: value.basis,
    confidence: "auto_safe",
  };
}

export function parseManualResolutionEnvelope(
  payloadJson: string
):
  | {
      ok: true;
      rows: ImportRow[];
      decisions: ManualResolutionDecisions;
      recommendations: Record<string, SubmittedPairRecommendation>;
      version: 1 | 2;
      fingerprint: string | null;
      confirmationFingerprint: string | null;
    }
  | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadJson);
  } catch {
    return { ok: false, message: "Import payload is not valid JSON." };
  }
  if (Array.isArray(parsed)) {
    return {
      ok: false,
      message:
        "Rejected manipulated import state: manual resolution decisions are required.",
    };
  }
  if (!isRecord(parsed)) {
    return { ok: false, message: "Invalid import payload." };
  }
  if (parsed.version !== MANUAL_RESOLUTION_VERSION && parsed.version !== 2) {
    return {
      ok: false,
      message: "Rejected manipulated import state: unknown manual-resolution decision.",
    };
  }
  const envelopeVersion = parsed.version === 2 ? 2 : 1;
  if (!Array.isArray(parsed.rows)) {
    return { ok: false, message: "Import payload must include the source rows." };
  }
  if (!isRecord(parsed.decisions)) {
    return {
      ok: false,
      message:
        "Rejected manipulated import state: manual resolution decisions are required.",
    };
  }

  const rows: ImportRow[] = [];
  for (const entry of parsed.rows) {
    const row = parseSubmittedRow(entry);
    if (!row) {
      return {
        ok: false,
        message: "Rejected manipulated import state: a source row is invalid.",
      };
    }
    rows.push(row);
  }

  const decisions = emptyManualResolutionDecisions();
  const rawDecisions = parsed.decisions;
  if (rawDecisions.pairs != null && !isRecord(rawDecisions.pairs)) {
    return { ok: false, message: "Invalid import payload." };
  }
  if (rawDecisions.clusters != null && !isRecord(rawDecisions.clusters)) {
    return { ok: false, message: "Invalid import payload." };
  }
  if (rawDecisions.rows != null && !isRecord(rawDecisions.rows)) {
    return { ok: false, message: "Invalid import payload." };
  }

  for (const [id, decision] of Object.entries(rawDecisions.pairs ?? {})) {
    if (typeof decision !== "string" || !PAIR_DECISIONS.has(decision as PairDecision)) {
      return {
        ok: false,
        message: "Rejected manipulated import state: unknown manual-resolution decision.",
      };
    }
    decisions.pairs[id] = decision as PairDecision;
  }
  for (const [id, decision] of Object.entries(rawDecisions.clusters ?? {})) {
    if (typeof decision !== "string" || !CLUSTER_DECISIONS.has(decision as ClusterDecision)) {
      return {
        ok: false,
        message: "Rejected manipulated import state: unknown manual-resolution decision.",
      };
    }
    decisions.clusters[id] = decision as ClusterDecision;
  }
  for (const [id, decision] of Object.entries(rawDecisions.rows ?? {})) {
    const parsedDecision = parseOwnerDecision(decision);
    if (!parsedDecision) {
      return {
        ok: false,
        message: "Rejected manipulated import state: unknown manual-resolution decision.",
      };
    }
    decisions.rows[id] = parsedDecision;
  }

  const recommendations: Record<string, SubmittedPairRecommendation> = {};
  if (parsed.recommendations != null && !isRecord(parsed.recommendations)) {
    return { ok: false, message: "Invalid import payload." };
  }
  for (const [id, recommendation] of Object.entries(parsed.recommendations ?? {})) {
    const parsedRecommendation = parseSubmittedRecommendation(recommendation);
    if (!parsedRecommendation) {
      return {
        ok: false,
        message:
          "Rejected manipulated import state: duplicate recommendation does not match server evidence.",
      };
    }
    recommendations[id] = parsedRecommendation;
  }

  let fingerprint: string | null = null;
  let confirmationFingerprint: string | null = null;
  let canonicalRows = rows;
  if (envelopeVersion === 2) {
    if (!isRecord(parsed.mapping)) {
      return { ok: false, message: "Import mapping is required." };
    }
    const canonical = canonicalizeMemberImport({
      rows,
      mapping: parsed.mapping,
      corrections: parsed.corrections,
      decisions,
      recommendations,
    });
    if (canonical.ok === false) return canonical;
    canonicalRows = canonical.result.rows;
    fingerprint = canonical.result.fingerprint;
    confirmationFingerprint =
      typeof parsed.confirmationFingerprint === "string"
        ? parsed.confirmationFingerprint
        : null;
  }

  return {
    ok: true,
    rows: canonicalRows,
    decisions,
    recommendations,
    version: envelopeVersion,
    fingerprint,
    confirmationFingerprint,
  };
}
