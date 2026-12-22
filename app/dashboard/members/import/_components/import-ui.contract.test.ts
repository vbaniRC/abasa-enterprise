import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "app/dashboard/members/import";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const page = read(`${root}/page.tsx`);
const wizard = read(`${root}/_components/ImportWizard.tsx`);
const upload = read(`${root}/_components/ImportUploadStep.tsx`);
const mapping = read(`${root}/_components/ImportMappingStep.tsx`);
const preview = read(`${root}/_components/ImportPreviewStep.tsx`);
const confirm = read(`${root}/_components/ImportConfirmStep.tsx`);
const result = read(`${root}/_components/ImportResultStep.tsx`);
const pipeline = read(`${root}/_lib/pipeline.ts`);
const membersPage = read("app/dashboard/members/page.tsx");

pass("page is a server shell with dry-run banner and ImportWizard", () => {
  assert.match(page, /export default async function MembersImportPage/);
  assert.match(page, /requireClubManager/);
  assert.doesNotMatch(page, /requireMembersUser/);
  assert.match(
    page,
    /Review a dry-run, then confirm LIVE Import\. Nothing is saved until you confirm\./
  );
  assert.match(page, /<ImportWizard/);
  assert.match(
    page,
    /from "@\/app\/dashboard\/members\/import\/_components\/ImportWizard"/
  );
});

pass("wizard owns upload→mapping→preview→confirm→result flow", () => {
  assert.match(wizard, /"use client"/);
  assert.match(wizard, /ImportUploadStep/);
  assert.match(wizard, /ImportMappingStep/);
  assert.match(wizard, /ImportPreviewStep/);
  assert.match(wizard, /ImportManualResolutionStep/);
  assert.match(wizard, /ImportConfirmStep/);
  assert.match(wizard, /ImportResultStep/);
  assert.match(wizard, /parseImportFile/);
  assert.match(wizard, /suggestColumnMapping/);
  assert.match(wizard, /buildImportRows/);
  assert.match(wizard, /loadImportExistingMembers/);
  assert.match(wizard, /runMemberImportDryRun/);
  assert.doesNotMatch(wizard, /executeMemberImportDryRun/);
  assert.match(wizard, /Explicit user action only/);
  assert.match(wizard, /server dry-run with preflight recheck/);
});

pass("upload step uses accessible file label and ModuleShell ui classes", () => {
  assert.match(upload, /htmlFor=\{inputId\}/);
  assert.match(upload, /Roster file/);
  assert.match(upload, /ui\.btnPrimary/);
  assert.match(upload, /accept=/);
  assert.match(upload, /inputRef\.current\.value = ""/);
});

pass("mapping step exposes labeled selects for target fields", () => {
  assert.match(mapping, /Map columns/);
  assert.match(mapping, /htmlFor=\{selectId\}/);
  assert.match(mapping, /ui\.input/);
  assert.match(mapping, /ui\.label/);
  assert.match(mapping, /Continue to preview/);
});

pass("preview filters All/Valid/Warnings/Errors/Duplicates and masks OIB", () => {
  assert.match(preview, /"all"/);
  assert.match(preview, /"valid"/);
  assert.match(preview, /"warnings"/);
  assert.match(preview, /"errors"/);
  assert.match(preview, /"duplicates"/);
  assert.match(preview, /\bAll\b/);
  assert.match(preview, /\bValid\b/);
  assert.match(preview, /\bWarnings\b/);
  assert.match(preview, /\bErrors\b/);
  assert.match(preview, /\bDuplicates\b/);
  assert.match(preview, /maskOib/);
  assert.doesNotMatch(preview, /row\.mapped\.oib\s*\?\?/ );
  assert.match(preview, /maskOib\(row\.mapped\.oib\)/);
  assert.match(preview, /maskEmail\(row\.mapped\.email\)/);
  assert.match(preview, /parentPlan\.status === "review"/);
  assert.match(preview, /Parent review/);
  assert.match(preview, /parentHint/);
  assert.match(preview, /parentPlan\.raw/);
  assert.doesNotMatch(preview, /return row\.parentPlan\.note/);
  // Import 1.7: Parent review stays visible; selection is member-only.
  assert.match(preview, /member only/);
  assert.match(preview, /isMemberImportRowEligible/);
  assert.match(preview, /disabled=\{!selectable\}/);
  assert.match(preview, /Valid New candidates are selected by default/);
  // Import 1.3: Duplicates filter includes NEEDS_REVIEW with possible/exact.
  assert.match(preview, /duplicateClass === "NEEDS_REVIEW"/);
  assert.match(preview, /DuplicateEvidencePanel/);
  assert.match(preview, /onDownloadDuplicateReport/);
  assert.match(preview, /Download duplicate report/);
  assert.match(preview, /stay excluded/);
});

const evidencePanel = read(
  `${root}/_components/DuplicateEvidencePanel.tsx`
);

pass("DuplicateEvidencePanel explains match reason/source/strength/action", () => {
  assert.match(evidencePanel, /"use client"/);
  assert.match(evidencePanel, /aria-expanded/);
  assert.match(evidencePanel, /Show match details/);
  assert.match(evidencePanel, /Hide match details/);
  assert.match(evidencePanel, /Same OIB/);
  assert.match(evidencePanel, /Same external code/);
  assert.match(evidencePanel, /Same name and date of birth/);
  assert.match(evidencePanel, /Conflicting identity/);
  assert.match(evidencePanel, /Duplicate within this file/);
  assert.match(evidencePanel, /Matches existing club member/);
  assert.match(evidencePanel, /Possible email match/);
  assert.match(evidencePanel, /Possible phone match/);
  assert.match(evidencePanel, /Another row in this file/);
  assert.match(evidencePanel, /Existing club member/);
  assert.match(evidencePanel, /Strong identifier/);
  assert.match(evidencePanel, /Possible match/);
  assert.match(evidencePanel, /Conflicting information/);
  assert.match(evidencePanel, /Review existing/);
  assert.match(evidencePanel, /Manual verification required/);
  assert.match(evidencePanel, /Duplicate detected\. Reason:/);
  assert.match(evidencePanel, /review both records before importing/);
  assert.match(evidencePanel, /Source row/);
  assert.match(evidencePanel, /club member #/);
  assert.match(evidencePanel, /evidenceFromLegacyMatch/);
  assert.match(evidencePanel, /duplicateTransparency/);
  // No full OIB display helpers; panel must not dump match email/phone.
  assert.doesNotMatch(evidencePanel, /match\.email/);
  assert.doesNotMatch(evidencePanel, /match\.phone/);
  assert.doesNotMatch(evidencePanel, /mapped\.oib(?!\))/);
});

pass("wizard select-all uses shared rowMatchesFilter", () => {
  const wizard = read(`${root}/_components/ImportWizard.tsx`);
  assert.match(wizard, /rowMatchesFilter/);
  assert.match(wizard, /filter\(\(row\) => rowMatchesFilter\(row, filter\)\)/);
  assert.match(wizard, /isMemberImportRowEligible/);
  assert.match(wizard, /clearIneligibleImportSelection/);
  assert.match(wizard, /handlePreviewContinue/);
});

pass("manual resolution step is owner-controlled and masks contact fields", () => {
  const review = read(`${root}/_components/ImportManualResolutionStep.tsx`);
  assert.match(review, /Keep row/);
  assert.match(review, /Exclude both/);
  assert.match(review, /Needs manual review/);
  assert.match(review, /Exclude as coach\/staff\/non-member/);
  assert.match(review, /does not infer/);
  assert.match(review, /maskOib/);
  assert.match(review, /maskPhone/);
  assert.match(review, /maskEmail/);
  assert.match(review, /review notes only/);
  assert.match(review, /Apply safe recommendations/);
  assert.match(review, /Review proposed keeper decisions/);
  assert.match(review, /Accept reviewed recommendations/);
  assert.match(review, /Undo bulk acceptance/);
  assert.match(review, /external code will not/);
  assert.match(review, /be imported/);
  assert.match(review, /ownerReviewProposal && decision == null/);
  assert.match(review, /It has not been imported/);
  assert.match(review, /isApplicableAutoSafePair/);
  assert.match(review, /applyOwnerReviewProposals/);
  assert.doesNotMatch(review, /localStorage|sessionStorage/);
  assert.match(review, /manual required/i);
  assert.match(review, /External codes differ/);
  assert.match(
    review,
    /Only the chosen keeper's external code is retained/
  );
  assert.match(review, /not merged or/);
  assert.match(review, /overwritten/);
  assert.doesNotMatch(review, /Apply manual recommendations/);
  assert.doesNotMatch(review, /\bage\b/i);
  assert.doesNotMatch(review, /clanovi|\.xlsx/i);
});

pass("wizard wires duplicate report download", () => {
  const wizard = read(`${root}/_components/ImportWizard.tsx`);
  assert.match(wizard, /downloadDuplicateReviewReport/);
  assert.match(wizard, /onDownloadDuplicateReport/);
});

pass("pipeline copies duplicateTransparency and passes rowNumber", () => {
  const pipeline = read(`${root}/_lib/pipeline.ts`);
  assert.match(pipeline, /duplicateTransparency:\s*classification\.transparency/);
  assert.match(pipeline, /rowNumber:\s*entry\.rowNumber/);
  // Write gate is enforced in execute/import-actions (not bundled into pipeline).
  assert.match(pipeline, /Production writes remain gated off/);
  // Import 1.7: parent review must not deselect New candidates.
  assert.match(pipeline, /defaultImportRowSelected/);
  assert.doesNotMatch(
    pipeline,
    /parentPlan\.status !== ["']review["']/
  );
});

pass("confirm shows exact counts, DRY-RUN badge, and gated live import", () => {
  assert.match(confirm, /IMPORT_PRODUCTION_WRITES_ENABLED/);
  assert.match(confirm, /DRY-RUN/);
  assert.match(confirm, /selectedCount/);
  assert.match(confirm, /summary\.totalRows/);
  assert.match(confirm, /summary\.newCandidates/);
  assert.match(confirm, /Pre-resolution New candidates/);
  assert.match(confirm, /wouldCreateMembers/);
  assert.doesNotMatch(confirm, /summary\.wouldCreateMembers/);
  assert.match(confirm, /summary\.exactMatches/);
  assert.match(confirm, /summary\.possibleDuplicates/);
  assert.match(confirm, /summary\.invalidRows/);
  assert.match(confirm, /summary\.parentReviewRows/);
  assert.match(confirm, /Would create members/);
  assert.match(confirm, /Included New candidates/);
  assert.match(confirm, /Included resolved duplicate keepers/);
  assert.match(confirm, /Excluded duplicate rows/);
  assert.match(confirm, /Excluded coach\/staff\/non-member rows/);
  assert.match(confirm, /Needs manual review/);
  assert.match(confirm, /Final member candidate count/);
  assert.match(confirm, /confirmBlocked/);
  assert.match(confirm, /Parent review/);
  assert.match(confirm, /member only/);
  assert.match(confirm, /willCreateAuthUser=false/);
  assert.match(confirm, /Live import \(unavailable\)/);
  assert.match(confirm, /never starts\s+automatically/i);
  assert.match(confirm, /Run dry-run simulation/);
  assert.doesNotMatch(confirm, /Import selected members/);
  assert.match(confirm, /ui\.btnPrimary/);
  // Live control must stay disabled — no client override path.
  assert.match(confirm, /disabled/);
  assert.match(confirm, /testLiveWritesEnabled = false/);
  assert.match(confirm, /!testLiveWritesEnabled/);
  assert.match(confirm, /onTestLiveImport/);
  assert.doesNotMatch(confirm, /onLiveImport/);
  assert.doesNotMatch(confirm, /ABASA_TEST_LIVE_IMPORT|EXPIRES_AT/);
  assert.match(confirm, /Live import \(unavailable\)/);
});

pass("result shows simulated labeling and never IMPORTED when not persisted", () => {
  assert.match(result, /Simulated dry-run result/);
  assert.match(result, /persisted=false/);
  assert.match(result, /executionStatusLabel/);
  assert.match(result, /DRY-RUN \/ Simulated/);
  assert.match(result, /IMPORTED/);
  assert.match(result, /SKIPPED/);
  assert.match(result, /FAILED/);
  assert.match(result, /NEEDS_REVIEW/);
  assert.match(result, /Would import \(simulated\)/);
  assert.match(result, /result\.imported/);
  assert.match(result, /result\.skipped/);
  assert.match(result, /result\.failed/);
  assert.match(result, /result\.needsReview/);
  assert.match(result, /onDownloadExecutionReport/);
  assert.match(result, /Download execution report/);
  assert.match(result, /sanitizeImportClientMessage\(result\.message\)/);
  assert.match(result, /sanitizeImportClientMessage\(row\.detail/);
  assert.match(result, /never labeled as actually imported/i);
  assert.match(result, /Back to members/);
  assert.match(result, /Back to manual resolution/);
  assert.match(wizard, /onBackToResolution/);
  assert.match(wizard, /claimsForAcceptedOwnerReview/);
  assert.match(wizard, /revertBulkPairDecisions/);
  assert.match(wizard, /retainUneditedBulkUndo/);
  assert.match(wizard, /bulkClaims/);
  assert.match(wizard, /canUndoBulk/);
  assert.match(wizard, /onUndoBulk/);
  // Back from Confirm or Result only changes the step. Decisions stay in
  // wizard React state. A new file, a rebuilt preview, and Start over clear
  // them. Refresh and leaving the page drop that state; persisting it would
  // be a separate change.
  assert.match(wizard, /onBack=\{\(\) => setStep\("review"\)\}/);
  assert.match(wizard, /onBackToResolution=\{\(\) => setStep\("review"\)\}/);
  assert.match(wizard, /finalMemberCandidateCount/);
  assert.doesNotMatch(wizard, /localStorage|sessionStorage/);
});

pass("wizard wires execution report download on result step", () => {
  const wizardSrc = read(`${root}/_components/ImportWizard.tsx`);
  assert.match(wizardSrc, /downloadExecutionReport/);
  assert.match(wizardSrc, /onDownloadExecutionReport/);
  assert.match(wizardSrc, /ExecutionReportDownload/);
});

pass("execution-report module exists with sanitize + minimal PII columns", () => {
  const report = read(`${root}/_lib/execution-report.ts`);
  assert.match(report, /sanitizeReportCell/);
  assert.match(report, /buildExecutionReport/);
  assert.match(report, /Member display name/);
  assert.match(report, /DRY-RUN \/ Simulated/);
  assert.match(report, /never labels non-persisted/i);
  assert.doesNotMatch(report, /mapped\.oib/);
  assert.doesNotMatch(report, /mapped\.email/);
  assert.doesNotMatch(report, /mapped\.phone/);
});

pass("pipeline composes real sibling modules (parse/validate/dupes/parents/execute)", () => {
  assert.match(pipeline, /from "\.\/parse"/);
  assert.match(pipeline, /from "\.\/column-mapping"/);
  assert.match(pipeline, /from "\.\/validate"/);
  assert.match(pipeline, /from "\.\/duplicates"/);
  assert.match(pipeline, /from "\.\/parents"/);
  assert.doesNotMatch(pipeline, /from "\.\/execute"/);
  assert.match(pipeline, /export async function parseImportFile/);
  assert.match(pipeline, /export \{ suggestColumnMapping, applyColumnMapping \}/);
  assert.match(pipeline, /export \{ validateMappedRow, planParentImport \}/);
  assert.match(pipeline, /export function classifyImportRows/);
  assert.doesNotMatch(pipeline, /export function executeMemberImportDryRun/);
  assert.doesNotMatch(pipeline, /TODO\(agent-7\)/);
  assert.match(pipeline, /maskOib/);
  assert.match(pipeline, /\*\* \*\*\* \*\*/);
});

pass("members page exposes Import Excel through the Actions menu", () => {
  const actions = read("app/dashboard/members/_components/MembersDirectoryActions.tsx");
  assert.match(membersPage, /MembersDirectoryActions/);
  assert.doesNotMatch(membersPage, /href="\/dashboard\/members\/import"/);
  assert.match(actions, /href="\/dashboard\/members\/import"/);
  assert.match(actions, /Import Excel/);
});

console.log("Import UI contract tests complete.");
