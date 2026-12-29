/**
 * C5c monthly compensation approval copy.
 * Dashboard currently renders English. Croatian copy follows the coaches catalog.
 */

import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachCompensationApprovalMessages = {
  title: string;
  description: string;
  navLabel: string;
  previewLink: string;
  configurationLink: string;
  boundaryNote: string;
  month: string;
  year: string;
  coach: string;
  allCoaches: string;
  status: string;
  allStatuses: string;
  applyFilters: string;
  summary: string;
  coachCount: string;
  draftCount: string;
  approvedCount: string;
  draftTotals: string;
  approvedTotals: string;
  model: string;
  currency: string;
  draftAmount: string;
  approvedAmount: string;
  lastAction: string;
  action: string;
  generateDraft: string;
  review: string;
  approve: string;
  reject: string;
  requestCorrection: string;
  viewHistory: string;
  none: string;
  draft: string;
  approved: string;
  rejected: string;
  superseded: string;
  confirmApprove: string;
  confirmReject: string;
  confirmCorrection: string;
  rejectionReason: string;
  correctionReason: string;
  stale: string;
  breakdown: string;
  agreements: string;
  approvedRecords: string;
  sessions: string;
  rates: string;
  rounding: string;
  snapshotTime: string;
  approvalInfo: string;
  rejectionInfo: string;
  correctionHistory: string;
  auditHistory: string;
  back: string;
  unavailable: string;
};

const en: CoachCompensationApprovalMessages = {
  title: "Monthly Compensation Approval",
  description:
    "Review, approve, reject, and correct monthly coach compensation. Approved amounts are internal authorizations, not payments.",
  navLabel: "Monthly Approval",
  previewLink: "Monthly Preview",
  configurationLink: "Compensation configuration",
  boundaryNote:
    "Approved compensation is an internally authorized amount. It is not a payment, payout, or invoice.",
  month: "Month",
  year: "Year",
  coach: "Coach",
  allCoaches: "All coaches",
  status: "Status",
  allStatuses: "All statuses",
  applyFilters: "Apply filters",
  summary: "Summary",
  coachCount: "Coaches",
  draftCount: "Drafts",
  approvedCount: "Approved",
  draftTotals: "Draft totals by currency",
  approvedTotals: "Approved totals by currency",
  model: "Model",
  currency: "Currency",
  draftAmount: "Draft amount",
  approvedAmount: "Approved amount",
  lastAction: "Last action",
  action: "Action",
  generateDraft: "Generate Draft",
  review: "Review",
  approve: "Approve",
  reject: "Reject",
  requestCorrection: "Request Correction",
  viewHistory: "View History",
  none: "No record",
  draft: "Draft",
  approved: "Approved",
  rejected: "Rejected",
  superseded: "Superseded",
  confirmApprove: "Approve this compensation draft? The approved snapshot will be locked.",
  confirmReject: "Reject this compensation draft? The rejected snapshot will stay in history.",
  confirmCorrection:
    "Request a correction? The approved snapshot stays in history and a replacement draft will need independent approval.",
  rejectionReason: "Rejection reason",
  correctionReason: "Correction reason",
  stale: "This draft is stale because the calculation sources changed. Generate a new draft.",
  breakdown: "Calculation breakdown",
  agreements: "Source agreements",
  approvedRecords: "Approved work records",
  sessions: "Training sessions counted",
  rates: "Rates",
  rounding: "Rounding",
  snapshotTime: "Snapshot timestamp",
  approvalInfo: "Approval",
  rejectionInfo: "Rejection",
  correctionHistory: "Correction history",
  auditHistory: "Audit history",
  back: "Back to monthly approval",
  unavailable:
    "Monthly compensation approval is not available until the C5c database migration is applied.",
};

const hr: CoachCompensationApprovalMessages = {
  ...en,
  title: "Mjesečno odobrenje naknade",
  description:
    "Pregled, odobrenje, odbijanje i ispravak mjesečne naknade trenera. Odobreni iznos nije plaćanje.",
  navLabel: "Mjesečno odobrenje",
  boundaryNote:
    "Odobrena naknada je interno odobreni iznos. To nije isplata, nalog za plaćanje ni račun.",
  generateDraft: "Izradi nacrt",
  approve: "Odobri",
  reject: "Odbij",
  requestCorrection: "Zatraži ispravak",
};

export function coachCompensationApprovalMessages(
  locale: "en" | "hr" = "en",
  terminology?: string | null
) {
  const base = locale === "hr" ? hr : en;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.compensationApprovalTitle,
    coach: staff.singular,
    allCoaches: staff.all,
    coachCount: staff.countLabel,
    description:
      locale === "hr"
        ? `Pregledajte, odobrite, odbijte i ispravite mjesečnu naknadu ${staff.genitivePlural}. Odobreni iznosi su interne autorizacije, a ne isplate.`
        : `Review, approve, reject, and correct monthly ${staff.singularLower} compensation. Approved amounts are internal authorizations, not payments.`,
  };
}
