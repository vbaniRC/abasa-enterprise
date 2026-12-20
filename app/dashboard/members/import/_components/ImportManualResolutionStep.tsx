"use client";

import { useMemo, useState } from "react";

import {
  ModuleAlert,
  ModuleChip,
  ModuleInset,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  normalizeExternalCode,
  type ExistingMemberCandidate,
} from "@/app/dashboard/members/import/_lib/duplicates";
import {
  applyOwnerReviewProposals,
  applySafeDuplicateRecommendations,
  assessManualResolution,
  isApplicableAutoSafePair,
  withPairDecision,
  type ManualResolutionDecisions,
  type NonMemberNote,
  type OwnerReviewProposal,
  type OwnerRowStatus,
  type PairDecision,
  type ResolutionCounts,
  type WithinFilePair,
} from "@/app/dashboard/members/import/_lib/manual-resolution";
import {
  maskEmail,
  maskOib,
  maskPhone,
} from "@/app/dashboard/members/import/_lib/pipeline";
import type { ImportRow } from "@/app/dashboard/members/import/_lib/types";

type QueueFilter = "included" | "non_member" | "needs_review" | "all";

const QUEUE_FILTERS: Array<{ id: QueueFilter; label: string }> = [
  { id: "included", label: "Included candidates" },
  { id: "non_member", label: "Non-member exclusions" },
  { id: "needs_review", label: "Needs review" },
  { id: "all", label: "All reviewable rows" },
];

const STATUS_OPTIONS: Array<{ id: OwnerRowStatus; label: string }> = [
  { id: "include_as_member", label: "Include as member" },
  {
    id: "exclude_non_member",
    label: "Exclude as coach/staff/non-member",
  },
  { id: "exclude_as_duplicate", label: "Exclude as duplicate" },
  { id: "needs_manual_review", label: "Needs manual review" },
];

const NOTE_OPTIONS: Array<{ id: NonMemberNote | ""; label: string }> = [
  { id: "", label: "No note" },
  { id: "coach", label: "Coach" },
  { id: "staff", label: "Staff" },
  { id: "administrator", label: "Administrator" },
  { id: "former_member", label: "Former member" },
  { id: "other_non_member", label: "Other non-member" },
];

type ImportManualResolutionStepProps = {
  rows: ImportRow[];
  decisions: ManualResolutionDecisions;
  existingMembers: ExistingMemberCandidate[];
  canUndoBulk: boolean;
  onDecisionsChange: (decisions: ManualResolutionDecisions) => void;
  onBulkAccept: (decisions: ManualResolutionDecisions) => void;
  onUndoBulk: () => void;
  onContinue: () => void;
  onBack: () => void;
  hideActions?: boolean;
};

function displayName(row: ImportRow): string {
  const last = row.mapped.last_name?.trim() ?? "";
  const first = row.mapped.first_name?.trim() ?? "";
  const name = `${last} ${first}`.trim();
  return name || "—";
}

function fieldText(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "—";
}

export function ImportManualResolutionStep({
  rows,
  decisions,
  existingMembers,
  canUndoBulk,
  onDecisionsChange,
  onBulkAccept,
  onUndoBulk,
  onContinue,
  onBack,
  hideActions = false,
}: ImportManualResolutionStepProps) {
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("included");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [excludedProposalIds, setExcludedProposalIds] = useState<string[]>([]);
  const [codeLossAcknowledged, setCodeLossAcknowledged] = useState(false);
  const assessment = useMemo(
    () => assessManualResolution(rows, decisions, existingMembers),
    [rows, decisions, existingMembers]
  );
  const rowByNumber = useMemo(
    () => new Map(rows.map((row) => [row.rowNumber, row])),
    [rows]
  );
  const outcomeByNumber = useMemo(
    () => new Map(assessment.outcomes.map((item) => [item.rowNumber, item.outcome])),
    [assessment.outcomes]
  );
  const grouped = new Set<number>([
    ...assessment.pairs.flatMap((pair) => [pair.leftRowNumber, pair.rightRowNumber]),
    ...assessment.clusters.flatMap((cluster) => cluster.rowNumbers),
  ]);

  const queueRows = rows.filter((row) => {
    const outcome = outcomeByNumber.get(row.rowNumber);
    if (!outcome) return false;
    const reviewable =
      !grouped.has(row.rowNumber) ||
      outcome === "included_keeper" ||
      outcome === "excluded_non_member";
    if (!reviewable) return false;
    if (queueFilter === "all") return true;
    if (queueFilter === "included") {
      return outcome === "included_new" || outcome === "included_keeper";
    }
    if (queueFilter === "non_member") return outcome === "excluded_non_member";
    return outcome === "needs_manual_review" || outcome === "unselected_new";
  });

  const canContinue =
    assessment.admitPayload && assessment.counts.finalMemberCandidateCount > 0;

  function choosePair(pair: WithinFilePair, decision: PairDecision) {
    onDecisionsChange(withPairDecision(decisions, pair, decision));
  }

  const autoSafePairs = assessment.pairs.filter(
    (pair) => pair.confidence === "auto_safe"
  );
  const stillOpen = (pair: WithinFilePair) => {
    const decision = decisions.pairs[pair.id];
    return (
      decision !== "keep_left" &&
      decision !== "keep_right" &&
      decision !== "exclude_both"
    );
  };
  const unresolvedAutoSafe = autoSafePairs.filter((pair) =>
    isApplicableAutoSafePair(pair, decisions)
  ).length;
  const ownerReviewRemaining = assessment.pairs.filter(
    (pair) => pair.confidence === "owner_review" && stillOpen(pair)
  ).length;
  const manualRequiredRemaining = assessment.pairs.filter(
    (pair) => pair.confidence === "manual_required" && stillOpen(pair)
  ).length;

  function applySafe() {
    onDecisionsChange(
      applySafeDuplicateRecommendations(rows, decisions, existingMembers)
    );
  }

  const ownerReviewPairs = assessment.pairs.filter(
    (pair) => pair.confidence === "owner_review"
  );
  const proposedPairs = ownerReviewPairs.filter(
    (pair) => pair.ownerReviewProposal != null && decisions.pairs[pair.id] == null
  );
  const ownerReviewWithoutProposal = ownerReviewPairs.filter(
    (pair) => pair.ownerReviewProposal == null
  ).length;
  const completedPairDecisions = assessment.pairs.filter((pair) => {
    const decision = decisions.pairs[pair.id];
    return (
      decision === "keep_left" ||
      decision === "keep_right" ||
      decision === "exclude_both"
    );
  }).length;
  const acceptedProposals = proposedPairs.filter(
    (pair) => !excludedProposalIds.includes(pair.id)
  );

  function toggleProposal(pairId: string) {
    setExcludedProposalIds((current) =>
      current.includes(pairId)
        ? current.filter((id) => id !== pairId)
        : [...current, pairId]
    );
  }

  function acceptReviewed() {
    if (!reviewOpen || !codeLossAcknowledged || acceptedProposals.length === 0) {
      return;
    }
    onBulkAccept(
      applyOwnerReviewProposals(
        rows,
        decisions,
        existingMembers,
        acceptedProposals.map((pair) => pair.id)
      )
    );
  }

  function undoBulk() {
    if (!canUndoBulk) return;
    onUndoBulk();
  }

  function chooseStatus(rowNumber: number, status: OwnerRowStatus) {
    const key = String(rowNumber);
    const previous = decisions.rows[key];
    onDecisionsChange({
      ...decisions,
      rows: {
        ...decisions.rows,
        [key]: {
          status,
          note: status === "exclude_non_member" ? previous?.note ?? null : null,
        },
      },
    });
  }

  function chooseNote(rowNumber: number, note: NonMemberNote | null) {
    const key = String(rowNumber);
    const previous = decisions.rows[key];
    if (previous?.status !== "exclude_non_member") return;
    onDecisionsChange({
      ...decisions,
      rows: {
        ...decisions.rows,
        [key]: { status: "exclude_non_member", note },
      },
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className={ui.kicker}>Step 4</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">
          Manual resolution
        </h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Resolve each within-file duplicate pair, then exclude anyone who must
          not be imported as a member. Only you can apply those labels. Nothing
          is written yet.
        </p>
      </div>

      <ResolutionCounts counts={assessment.counts} />

      {assessment.rejected ? (
        <ModuleAlert tone="danger">{assessment.publicMessage}</ModuleAlert>
      ) : null}
      {assessment.confirmBlocked ? (
        <ModuleAlert tone="warning">
          <p className="font-semibold">Confirm is blocked</p>
          <ul className="mt-2 list-disc pl-5">
            {assessment.blockReasons.slice(0, 8).map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </ModuleAlert>
      ) : null}

      <section className="flex flex-col gap-4" aria-label="Duplicate pairs">
        <div>
          <h4 className="text-lg font-semibold text-heading">Duplicate pairs</h4>
          <p className="mt-1 text-sm leading-6 text-content-subtle">
            {assessment.pairs.length === 0
              ? "No within-file duplicate pairs."
              : `${assessment.pairs.length} pairs. AUTO-SAFE is a recommendation until you accept it. Both rows of a pair cannot be imported.`}
          </p>
        </div>
        <ModuleInset>
          <div className="grid gap-3 sm:grid-cols-3">
            <p>
              <span className="font-semibold text-heading">{autoSafePairs.length}</span>{" "}
              AUTO-SAFE
            </p>
            <p>
              <span className="font-semibold text-heading">{ownerReviewRemaining}</span>{" "}
              remaining for owner review
            </p>
            <p>
              <span className="font-semibold text-heading">{manualRequiredRemaining}</span>{" "}
              manual required
            </p>
          </div>
          <p className="mt-3 text-sm leading-6 text-content-subtle">
            Apply safe recommendations fills only unresolved AUTO-SAFE pairs.
            Owner review proposals stay in a separate review list until you
            accept them. Manual required pairs are never applied in bulk. You
            can change any applied keeper before confirm.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={ui.btnSecondary}
              disabled={unresolvedAutoSafe === 0}
              onClick={applySafe}
            >
              Apply safe recommendations
              {unresolvedAutoSafe > 0 ? ` (${unresolvedAutoSafe})` : ""}
            </button>
            <button
              type="button"
              className={ui.btnSecondary}
              aria-expanded={reviewOpen}
              onClick={() => setReviewOpen(true)}
            >
              Review proposed keeper decisions
            </button>
            {canUndoBulk ? (
              <button type="button" className={ui.btnSecondary} onClick={undoBulk}>
                Undo bulk acceptance
              </button>
            ) : null}
          </div>
        </ModuleInset>
        {reviewOpen ? (
          <OwnerReviewBulkPanel
            ownerReviewCount={ownerReviewPairs.length}
            proposedCount={proposedPairs.length}
            withoutProposalCount={ownerReviewWithoutProposal}
            manualRequiredCount={
              assessment.pairs.filter((pair) => pair.confidence === "manual_required")
                .length
            }
            completedCount={completedPairDecisions}
            excludedProposalIds={excludedProposalIds}
            acceptedCount={acceptedProposals.length}
            acknowledged={codeLossAcknowledged}
            onToggleProposal={toggleProposal}
            onAcknowledge={setCodeLossAcknowledged}
            onAccept={acceptReviewed}
            rowsByNumber={rowByNumber}
            pairs={proposedPairs}
          />
        ) : null}
        {assessment.pairs.map((pair) => {
          const left = rowByNumber.get(pair.leftRowNumber);
          const right = rowByNumber.get(pair.rightRowNumber);
          if (!left || !right) return null;
          return (
            <PairCard
              key={pair.id}
              pair={pair}
              left={left}
              right={right}
              decision={decisions.pairs[pair.id]}
              onDecide={(decision) => choosePair(pair, decision)}
            />
          );
        })}
        {assessment.clusters.map((cluster) => (
          <ModuleInset key={cluster.id}>
            <p className="text-sm font-semibold text-heading">
              Duplicate group {cluster.rowNumbers.join(" / ")}
            </p>
            <p className="mt-1 text-sm leading-6 text-content-muted">
              {cluster.importableRowNumber == null
                ? "More than two rows share an identity key. No row from this group can be imported. Exclude the group, or leave it in manual review."
                : "Invalid rows in this group cannot be imported. Keep the valid row, exclude the group, or leave it in manual review."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {cluster.importableRowNumber == null ? null : (
                <button
                  type="button"
                  className={
                    decisions.clusters[cluster.id] === "keep_importable"
                      ? ui.btnPrimary
                      : ui.btnSecondary
                  }
                  aria-pressed={decisions.clusters[cluster.id] === "keep_importable"}
                  onClick={() =>
                    onDecisionsChange({
                      ...decisions,
                      clusters: {
                        ...decisions.clusters,
                        [cluster.id]: "keep_importable",
                      },
                    })
                  }
                >
                  Keep row {cluster.importableRowNumber}
                </button>
              )}
              <button
                type="button"
                className={
                  decisions.clusters[cluster.id] === "exclude_all"
                    ? ui.btnPrimary
                    : ui.btnSecondary
                }
                aria-pressed={decisions.clusters[cluster.id] === "exclude_all"}
                onClick={() =>
                  onDecisionsChange({
                    ...decisions,
                    clusters: { ...decisions.clusters, [cluster.id]: "exclude_all" },
                  })
                }
              >
                Exclude all
              </button>
              <button
                type="button"
                className={
                  decisions.clusters[cluster.id] === "needs_manual_review"
                    ? ui.btnPrimary
                    : ui.btnSecondary
                }
                aria-pressed={
                  decisions.clusters[cluster.id] === "needs_manual_review"
                }
                onClick={() =>
                  onDecisionsChange({
                    ...decisions,
                    clusters: {
                      ...decisions.clusters,
                      [cluster.id]: "needs_manual_review",
                    },
                  })
                }
              >
                Needs manual review
              </button>
            </div>
          </ModuleInset>
        ))}
      </section>

      <section className="flex flex-col gap-4" aria-label="Non-member review">
        <div>
          <h4 className="text-lg font-semibold text-heading">
            Coach, staff, and other non-members
          </h4>
          <p className="mt-1 text-sm leading-6 text-content-subtle">
            The import does not infer a coach, trainer, staff member,
            administrator, parent, or other non-member from a date of birth,
            name, email, parent text, or any other personal field. Labels you
            choose are review notes only. They do not create coach, profile, or
            Auth records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Review queue">
          {QUEUE_FILTERS.map((filter) => {
            const active = queueFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={active ? ui.btnPrimary : ui.btnSecondary}
                onClick={() => setQueueFilter(filter.id)}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th} scope="col">Row</th>
                <th className={ui.th} scope="col">Name</th>
                <th className={ui.th} scope="col">Code</th>
                <th className={ui.th} scope="col">Email</th>
                <th className={ui.th} scope="col">Owner status</th>
                <th className={ui.th} scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {queueRows.length === 0 ? (
                <tr className={ui.tr}>
                  <td className={ui.td} colSpan={6}>
                    No rows in this queue.
                  </td>
                </tr>
              ) : (
                queueRows.map((row) => {
                  const key = String(row.rowNumber);
                  const explicit = decisions.rows[key];
                  const outcome = outcomeByNumber.get(row.rowNumber);
                  const included =
                    outcome === "included_new" || outcome === "included_keeper";
                  const statusValue =
                    explicit?.status ?? (included ? "include_as_member" : "");
                  return (
                    <tr key={row.rowNumber} className={ui.tr}>
                      <td className={ui.td}>{row.rowNumber}</td>
                      <td className={ui.td}>{displayName(row)}</td>
                      <td className={ui.td}>{fieldText(row.mapped.external_code)}</td>
                      <td className={ui.td}>{maskEmail(row.mapped.email)}</td>
                      <td className={ui.td}>
                        <label className="sr-only" htmlFor={`status-${row.rowNumber}`}>
                          Status for row {row.rowNumber}
                        </label>
                        <select
                          id={`status-${row.rowNumber}`}
                          className={ui.input}
                          value={statusValue}
                          onChange={(event) =>
                            chooseStatus(
                              row.rowNumber,
                              event.target.value as OwnerRowStatus
                            )
                          }
                        >
                          {statusValue === "" ? (
                            <option value="">Choose a status</option>
                          ) : null}
                          {STATUS_OPTIONS.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={ui.td}>
                        <label className="sr-only" htmlFor={`note-${row.rowNumber}`}>
                          Note for row {row.rowNumber}
                        </label>
                        <select
                          id={`note-${row.rowNumber}`}
                          className={ui.input}
                          value={explicit?.note ?? ""}
                          disabled={explicit?.status !== "exclude_non_member"}
                          onChange={(event) =>
                            chooseNote(
                              row.rowNumber,
                              event.target.value
                                ? (event.target.value as NonMemberNote)
                                : null
                            )
                          }
                        >
                          {NOTE_OPTIONS.map((option) => (
                            <option key={option.id || "none"} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {hideActions ? null : (
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
        <button type="button" className={ui.btnSecondary} onClick={onBack}>
          Back
        </button>
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={!canContinue}
          onClick={onContinue}
        >
          Continue to confirm ({assessment.counts.finalMemberCandidateCount})
        </button>
      </div>
      )}
    </div>
  );
}

function ResolutionCounts({ counts }: { counts: ResolutionCounts }) {
  const items: Array<{ label: string; value: number }> = [
    { label: "Included New candidates", value: counts.includedNewCandidates },
    {
      label: "Included resolved duplicate keepers",
      value: counts.includedResolvedDuplicateKeepers,
    },
    { label: "Excluded duplicate rows", value: counts.excludedDuplicateRows },
    {
      label: "Excluded coach/staff/non-member rows",
      value: counts.excludedNonMemberRows,
    },
    { label: "Needs manual review", value: counts.needsManualReview },
    { label: "Invalid", value: counts.invalid },
    {
      label: "Final member candidate count",
      value: counts.finalMemberCandidateCount,
    },
    {
      label: "Excluded confirmed matches",
      value: counts.excludedConfirmedMatches,
    },
    {
      label: "Excluded unresolved matches",
      value: counts.excludedUnresolvedMatches,
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <ModuleChip key={item.label}>
          <p className="font-semibold text-heading">{item.value}</p>
          <p className="mt-1">{item.label}</p>
        </ModuleChip>
      ))}
    </div>
  );
}

function confidenceCopy(pair: WithinFilePair): string {
  if (pair.confidence === "auto_safe" && pair.recommendation) {
    const row =
      pair.recommendation.decision === "keep_left"
        ? pair.leftRowNumber
        : pair.rightRowNumber;
    const basis =
      pair.recommendation.basis === "more_complete"
        ? "more complete source row"
        : "equivalent source rows";
    return `AUTO-SAFE: keep row ${row} (${basis}). Not applied until you accept it.`;
  }
  if (pair.confidence === "owner_review") {
    if (pair.ownerReviewProposal) {
      return "Owner review. A proposed keeper is listed under Review proposed keeper decisions.";
    }
    return "Owner review. Likely the same member, but the difference needs your own decision. This pair is not included in bulk acceptance.";
  }
  return "Manual required. Conflicting or insufficient identity. Choose a keeper, exclude both, or leave it for review.";
}

function PairCard({
  pair,
  left,
  right,
  decision,
  onDecide,
}: {
  pair: WithinFilePair;
  left: ImportRow;
  right: ImportRow;
  decision: PairDecision | undefined;
  onDecide: (decision: PairDecision) => void;
}) {
  const actions: Array<{ id: PairDecision; label: string }> = [
    {
      id: "keep_left",
      label: `Keep row ${pair.leftRowNumber}, exclude row ${pair.rightRowNumber}`,
    },
    {
      id: "keep_right",
      label: `Keep row ${pair.rightRowNumber}, exclude row ${pair.leftRowNumber}`,
    },
    { id: "exclude_both", label: "Exclude both" },
    { id: "needs_manual_review", label: "Needs manual review" },
  ];
  const recommended = pair.recommendation?.decision ?? null;
  const leftCode = normalizeExternalCode(left.mapped.external_code);
  const rightCode = normalizeExternalCode(right.mapped.external_code);
  const externalCodesDiffer =
    leftCode != null && rightCode != null && leftCode !== rightCode;

  return (
    <article className="rounded-3xl border border-panel bg-panel p-5 shadow-panel">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h5 className="font-semibold text-heading">
            Rows {pair.leftRowNumber} and {pair.rightRowNumber}
          </h5>
          <p className="mt-1 text-sm text-content-muted">
            {pair.matchLabels.length > 0
              ? pair.matchLabels.join(" · ")
              : "Within-file duplicate"}
          </p>
        </div>
        <p className="text-sm text-content-muted">{confidenceCopy(pair)}</p>
      </div>
      {pair.ownerReviewProposal && decision == null ? (
        <p className="mt-3 text-sm leading-6 text-content-muted">
          Proposed keeper is row {pair.ownerReviewProposal.keeperRowNumber}.
          This proposal is not applied until you accept it from Review proposed
          keeper decisions.
        </p>
      ) : null}
      {pair.ownerReviewProposal &&
      decision === pair.ownerReviewProposal.decision ? (
        <p className="mt-3 text-sm leading-6 text-content-muted">
          Proposed keeper row {pair.ownerReviewProposal.keeperRowNumber} is the
          recorded session decision. It has not been imported.
        </p>
      ) : null}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <PairSide row={left} />
        <PairSide row={right} />
      </div>
      {externalCodesDiffer ? (
        <div className="mt-4">
          <ModuleAlert tone="warning">
            <p>
              {`External codes differ: row ${pair.leftRowNumber} is ${leftCode}, row ${pair.rightRowNumber} is ${rightCode}. Only the chosen keeper's external code is retained. The other code is not merged or overwritten.`}
            </p>
          </ModuleAlert>
        </div>
      ) : null}
      <div
        className="mt-4 flex flex-col gap-2"
        role="group"
        aria-label={`Decision for rows ${pair.leftRowNumber} and ${pair.rightRowNumber}`}
      >
        {actions.map((action) => {
          const selected = decision === action.id;
          const isRecommended = recommended === action.id;
          return (
            <button
              key={action.id}
              type="button"
              className={selected ? ui.btnPrimary : ui.btnSecondary}
              aria-pressed={selected}
              onClick={() => onDecide(action.id)}
            >
              {action.label}
              {isRecommended ? " (recommended)" : ""}
            </button>
          );
        })}
      </div>
    </article>
  );
}

function PairSide({ row }: { row: ImportRow }) {
  const fields: Array<{ label: string; value: string }> = [
    { label: "Source row", value: String(row.rowNumber) },
    { label: "External code", value: fieldText(row.mapped.external_code) },
    { label: "Member name", value: displayName(row) },
    { label: "Parent raw text", value: fieldText(row.mapped.parent_names_raw) },
    { label: "Date of birth", value: fieldText(row.mapped.date_of_birth) },
    { label: "Gender", value: fieldText(row.mapped.gender) },
    { label: "OIB", value: maskOib(row.mapped.oib) },
    { label: "Phone", value: maskPhone(row.mapped.phone) },
    { label: "Address", value: fieldText(row.mapped.address) },
    { label: "Email", value: maskEmail(row.mapped.email) },
  ];
  return (
    <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 rounded-2xl border border-panel bg-panel-inset p-4 text-sm">
      {fields.map((field) => (
        <div key={field.label} className="contents">
          <dt className="text-content-muted">{field.label}</dt>
          <dd className="text-heading">{field.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function OwnerReviewBulkPanel({
  ownerReviewCount,
  proposedCount,
  withoutProposalCount,
  manualRequiredCount,
  completedCount,
  excludedProposalIds,
  acceptedCount,
  acknowledged,
  onToggleProposal,
  onAcknowledge,
  onAccept,
  rowsByNumber,
  pairs,
}: {
  ownerReviewCount: number;
  proposedCount: number;
  withoutProposalCount: number;
  manualRequiredCount: number;
  completedCount: number;
  excludedProposalIds: string[];
  acceptedCount: number;
  acknowledged: boolean;
  onToggleProposal: (pairId: string) => void;
  onAcknowledge: (checked: boolean) => void;
  onAccept: () => void;
  rowsByNumber: Map<number, ImportRow>;
  pairs: WithinFilePair[];
}) {
  const counts: Array<{ label: string; value: number }> = [
    { label: "Owner review pairs", value: ownerReviewCount },
    { label: "With a proposed keeper", value: proposedCount },
    { label: "Without a recommendation", value: withoutProposalCount },
    { label: "Manual required pairs", value: manualRequiredCount },
    { label: "Decisions already completed", value: completedCount },
  ];
  return (
    <section className="flex flex-col gap-4" aria-label="Proposed keeper decisions">
      <div>
        <h4 className="text-lg font-semibold text-heading">
          Review proposed keeper decisions
        </h4>
        <p className="mt-1 text-sm leading-6 text-content-subtle">
          These proposals are not applied until you accept them. External codes
          stay visible. Nothing is imported yet, and manual required pairs are
          not included.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {counts.map((item) => (
          <ModuleChip key={item.label}>
            <p className="font-semibold text-heading">{item.value}</p>
            <p className="mt-1">{item.label}</p>
          </ModuleChip>
        ))}
      </div>
      {pairs.length === 0 ? (
        <p className="text-sm text-content-muted">
          No unresolved owner-review proposals.
        </p>
      ) : (
        pairs.map((pair) => {
          const proposal = pair.ownerReviewProposal;
          if (!proposal) return null;
          return (
            <ProposalCard
              key={pair.id}
              pair={pair}
              proposal={proposal}
              included={!excludedProposalIds.includes(pair.id)}
              leftName={displayName(rowsByNumber.get(pair.leftRowNumber)!)}
              rightName={displayName(rowsByNumber.get(pair.rightRowNumber)!)}
              onToggle={() => onToggleProposal(pair.id)}
            />
          );
        })
      )}
      <ModuleInset>
        <p className="text-sm font-semibold text-heading">
          This will keep {acceptedCount} keeper {acceptedCount === 1 ? "row" : "rows"} and
          exclude {acceptedCount} peer {acceptedCount === 1 ? "row" : "rows"}.
        </p>
        <label className="mt-3 flex items-start gap-2 text-sm leading-6 text-content">
          <input
            type="checkbox"
            className="mt-1"
            checked={acknowledged}
            onChange={(event) => onAcknowledge(event.target.checked)}
          />
          <span>
            I understand the excluded source row&apos;s external code will not
            be imported.
          </span>
        </label>
        <button
          type="button"
          className={`${ui.btnPrimary} mt-3`}
          disabled={!acknowledged || acceptedCount === 0}
          onClick={onAccept}
        >
          Accept reviewed recommendations
        </button>
      </ModuleInset>
    </section>
  );
}

function ProposalCard({
  pair,
  proposal,
  included,
  leftName,
  rightName,
  onToggle,
}: {
  pair: WithinFilePair;
  proposal: OwnerReviewProposal;
  included: boolean;
  leftName: string;
  rightName: string;
  onToggle: () => void;
}) {
  return (
    <article className="rounded-3xl border border-panel bg-panel p-5">
      <label className="flex items-start gap-2 text-sm font-semibold text-heading">
        <input
          type="checkbox"
          className="mt-1"
          checked={included}
          onChange={onToggle}
        />
        <span>
          Include rows {pair.leftRowNumber} and {pair.rightRowNumber}
        </span>
      </label>
      <dl className="mt-3 grid gap-2 text-sm">
        <div>
          <dt className="text-content-muted">Source rows</dt>
          <dd className="text-heading">
            {pair.leftRowNumber} ({leftName}) and {pair.rightRowNumber} ({rightName})
          </dd>
        </div>
        <div>
          <dt className="text-content-muted">External codes</dt>
          <dd className="text-heading">
            Row {pair.leftRowNumber} is {proposal.leftExternalCode}. Row{" "}
            {pair.rightRowNumber} is {proposal.rightExternalCode}.
          </dd>
        </div>
        <div>
          <dt className="text-content-muted">Recommended keeper</dt>
          <dd className="text-heading">Row {proposal.keeperRowNumber}</dd>
        </div>
        <div>
          <dt className="text-content-muted">Excluded peer</dt>
          <dd className="text-heading">Row {proposal.excludedRowNumber}</dd>
        </div>
        <div>
          <dt className="text-content-muted">Identity evidence</dt>
          <dd className="text-heading">{proposal.identitySummary}</dd>
        </div>
        <div>
          <dt className="text-content-muted">Completeness</dt>
          <dd className="text-heading">{proposal.completenessSummary}</dd>
        </div>
        <div>
          <dt className="text-content-muted">Differences</dt>
          <dd className="text-heading">{proposal.differences.join(" ")}</dd>
        </div>
        <div>
          <dt className="text-content-muted">Why this keeper</dt>
          <dd className="text-heading">{proposal.reason}</dd>
        </div>
      </dl>
    </article>
  );
}
