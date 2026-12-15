"use client";

import { useId, useState } from "react";

import { ModuleInset, ui } from "@/app/dashboard/_components/ModuleShell";
import type {
  DuplicateClass,
  ExistingMemberMatch,
  ImportRow,
  MatchEvidence,
  MatchReasonCode,
  MatchSourceKind,
  MatchStrength,
  SuggestedDuplicateAction,
} from "@/app/dashboard/members/import/_lib/types";

/** Rows that show the expandable evidence panel. */
export const DUPLICATE_REVIEW_CLASSES: ReadonlySet<DuplicateClass> =
  new Set<DuplicateClass>([
    "POSSIBLE_DUPLICATE",
    "EXACT_MATCH",
    "NEEDS_REVIEW",
  ]);

export function isDuplicateReviewRow(row: ImportRow): boolean {
  return DUPLICATE_REVIEW_CLASSES.has(row.duplicateClass);
}

const REASON_LABELS: Record<MatchReasonCode, string> = {
  SAME_OIB: "Same OIB",
  SAME_EXTERNAL_CODE: "Same external code",
  SAME_NAME_DOB: "Same name and date of birth",
  CONFLICTING_IDENTITY: "Conflicting identity",
  WITHIN_FILE_DUPLICATE: "Duplicate within this file",
  EXISTING_DATABASE_MATCH: "Matches existing club member",
  SOFT_EMAIL: "Possible email match",
  SOFT_PHONE: "Possible phone match",
};

const STRENGTH_LABELS: Record<MatchStrength, string> = {
  strong_identifier: "Strong identifier",
  possible_match: "Possible match",
  conflicting_information: "Conflicting information",
};

const ACTION_LABELS: Record<SuggestedDuplicateAction, string> = {
  review_existing: "Review existing",
  skip: "Skip",
  manual_verification_required: "Manual verification required",
  import_as_new: "Import as new",
};

const SOURCE_LABELS: Record<MatchSourceKind, string> = {
  within_file: "Another row in this file",
  existing_member: "Existing club member",
};

function labelForReason(code: MatchReasonCode): string {
  return REASON_LABELS[code] ?? code;
}

/**
 * Minimal legacy → evidence fallback when Agent 1 transparency is not yet
 * attached. Maps known matchReasons tokens only — does not re-run matching.
 */
export function evidenceFromLegacyMatch(
  match: ExistingMemberMatch,
  duplicateClass: DuplicateClass
): MatchEvidence {
  if (match.evidence) return match.evidence;

  const reasons = match.matchReasons ?? [];
  const reasonCodes: MatchReasonCode[] = [];
  const withinFile = reasons.some(
    (r) => r.startsWith("within_file_") || r === "import_row" || r.startsWith("import_row:")
  );

  if (withinFile) reasonCodes.push("WITHIN_FILE_DUPLICATE");
  else reasonCodes.push("EXISTING_DATABASE_MATCH");

  if (reasons.includes("oib") || reasons.includes("within_file_oib")) {
    reasonCodes.push("SAME_OIB");
  }
  if (
    reasons.includes("external_code") ||
    reasons.includes("within_file_external_code")
  ) {
    reasonCodes.push("SAME_EXTERNAL_CODE");
  }
  if (
    (reasons.includes("name") && reasons.includes("date_of_birth")) ||
    reasons.includes("within_file_name_dob")
  ) {
    reasonCodes.push("SAME_NAME_DOB");
  }
  if (
    reasons.includes("oib_conflict") ||
    reasons.includes("external_code_conflict")
  ) {
    reasonCodes.push("CONFLICTING_IDENTITY");
  }
  if (reasons.includes("email")) reasonCodes.push("SOFT_EMAIL");
  if (reasons.includes("phone")) reasonCodes.push("SOFT_PHONE");

  const uniqueCodes = Array.from(new Set(reasonCodes));
  const primaryPriority: MatchReasonCode[] = [
    "CONFLICTING_IDENTITY",
    "SAME_OIB",
    "SAME_EXTERNAL_CODE",
    "SAME_NAME_DOB",
    "WITHIN_FILE_DUPLICATE",
    "EXISTING_DATABASE_MATCH",
    "SOFT_EMAIL",
    "SOFT_PHONE",
  ];
  const primaryReason =
    primaryPriority.find((c) => uniqueCodes.includes(c)) ??
    uniqueCodes[0] ??
    "EXISTING_DATABASE_MATCH";

  let matchingRowNumber: number | null = null;
  for (const r of reasons) {
    const m = /^import_row:(\d+)$/.exec(r);
    if (m) {
      matchingRowNumber = Number(m[1]);
      break;
    }
  }

  const sourceKind: MatchSourceKind = withinFile
    ? "within_file"
    : "existing_member";

  let strength: MatchStrength = "possible_match";
  if (duplicateClass === "EXACT_MATCH") strength = "strong_identifier";
  else if (
    duplicateClass === "NEEDS_REVIEW" ||
    uniqueCodes.includes("CONFLICTING_IDENTITY")
  ) {
    strength = "conflicting_information";
  }

  let suggestedAction: SuggestedDuplicateAction = "manual_verification_required";
  if (duplicateClass === "EXACT_MATCH") suggestedAction = "skip";
  else if (sourceKind === "existing_member") suggestedAction = "review_existing";

  const matchingMemberRef =
    sourceKind === "existing_member" && match.id > 0
      ? `club member #${match.id}`
      : null;

  const summaryParts = uniqueCodes.map(labelForReason).join("; ");

  return {
    reasonCodes: uniqueCodes,
    primaryReason,
    sourceKind,
    matchingRowNumber,
    matchingMemberRef,
    strength,
    suggestedAction,
    summary: summaryParts || "Match details unavailable",
  };
}

export function resolveRowEvidences(row: ImportRow): MatchEvidence[] {
  if (row.duplicateTransparency?.evidences?.length) {
    return row.duplicateTransparency.evidences;
  }
  if (row.duplicateTransparency?.primary) {
    return [row.duplicateTransparency.primary];
  }
  if (row.matches.length > 0) {
    return row.matches.map((m) =>
      evidenceFromLegacyMatch(m, row.duplicateClass)
    );
  }
  // Flagged with no match payloads — still show a minimal shell.
  return [
    {
      reasonCodes:
        row.duplicateClass === "NEEDS_REVIEW"
          ? ["CONFLICTING_IDENTITY"]
          : ["EXISTING_DATABASE_MATCH"],
      primaryReason:
        row.duplicateClass === "NEEDS_REVIEW"
          ? "CONFLICTING_IDENTITY"
          : "EXISTING_DATABASE_MATCH",
      sourceKind: "existing_member",
      matchingRowNumber: null,
      matchingMemberRef: null,
      strength:
        row.duplicateClass === "EXACT_MATCH"
          ? "strong_identifier"
          : row.duplicateClass === "NEEDS_REVIEW"
            ? "conflicting_information"
            : "possible_match",
      suggestedAction:
        row.duplicateClass === "EXACT_MATCH"
          ? "skip"
          : "manual_verification_required",
      summary: "Duplicate flagged — detailed evidence not yet attached.",
    },
  ];
}

function matchingRecordLabel(evidence: MatchEvidence): string {
  if (
    evidence.sourceKind === "within_file" &&
    evidence.matchingRowNumber != null
  ) {
    return `Source row ${evidence.matchingRowNumber}`;
  }
  if (evidence.matchingMemberRef) return evidence.matchingMemberRef;
  if (evidence.sourceKind === "existing_member") {
    return "Existing club member";
  }
  return "Another row in this file";
}

function recommendationCopy(evidence: MatchEvidence): string {
  const reason = labelForReason(evidence.primaryReason);
  const source = SOURCE_LABELS[evidence.sourceKind];
  const action = ACTION_LABELS[evidence.suggestedAction];
  return `Duplicate detected. Reason: ${reason}. Matching source: ${source}. Recommendation: ${action} — review both records before importing.`;
}

type DuplicateEvidencePanelProps = {
  row: ImportRow;
  /** Optional display name for the current row (no extra PII). */
  displayName?: string;
};

export function DuplicateEvidencePanel({
  row,
  displayName,
}: DuplicateEvidencePanelProps) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const evidences = resolveRowEvidences(row);
  const primary = evidences[0];
  if (!primary) return null;

  const title = displayName?.trim()
    ? `Why flagged — ${displayName.trim()}`
    : `Why flagged — row ${row.rowNumber}`;

  return (
    <div className="mt-2">
      <button
        type="button"
        className={`${ui.btnSecondary} w-full justify-between px-3 py-2 text-left text-xs sm:w-auto sm:min-w-[12rem]`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
        <span>{open ? "Hide match details" : "Show match details"}</span>
        <span aria-hidden="true" className="text-content-muted">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open ? (
        <div
          id={panelId}
          role="region"
          aria-label={title}
          className="mt-3 flex flex-col gap-3"
        >
          {evidences.map((evidence, index) => (
            <ModuleInset
              key={`${evidence.primaryReason}-${evidence.matchingRowNumber ?? evidence.matchingMemberRef ?? index}`}
              className="text-sm"
            >
              <p className={`${ui.kicker} text-[0.65rem]`}>
                Match {evidences.length > 1 ? index + 1 : "evidence"}
              </p>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-[0.14em] text-content-faint">
                    Match reason
                  </dt>
                  <dd className="mt-1 text-heading">
                    {evidence.reasonCodes.map(labelForReason).join(" · ") ||
                      labelForReason(evidence.primaryReason)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-[0.14em] text-content-faint">
                    Match source
                  </dt>
                  <dd className="mt-1 text-heading">
                    {SOURCE_LABELS[evidence.sourceKind]}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-[0.14em] text-content-faint">
                    Matching record
                  </dt>
                  <dd className="mt-1 text-heading">
                    {matchingRecordLabel(evidence)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-[0.14em] text-content-faint">
                    Match strength
                  </dt>
                  <dd className="mt-1 text-heading">
                    {STRENGTH_LABELS[evidence.strength]}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium uppercase tracking-[0.14em] text-content-faint">
                    Suggested action
                  </dt>
                  <dd className="mt-1 text-heading">
                    {ACTION_LABELS[evidence.suggestedAction]}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 leading-6 text-content-subtle">
                {recommendationCopy(evidence)}
              </p>
              {evidence.summary ? (
                <p className="mt-2 text-xs leading-5 text-content-muted">
                  {evidence.summary}
                </p>
              ) : null}
            </ModuleInset>
          ))}
        </div>
      ) : null}
    </div>
  );
}
