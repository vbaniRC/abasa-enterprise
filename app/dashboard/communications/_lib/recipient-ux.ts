import type {
  RecipientSelection,
  ResolvedRecipient,
} from "@/app/dashboard/communications/_lib/recipients";

export type RecipientPreviewInputs = {
  category: string;
  replyMode: string;
  selection: RecipientSelection;
};

function sameIds(left: Array<string | number>, right: Array<string | number>) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => String(value) === String(right[index]));
}

export function recipientPreviewInputsMatch(
  left: RecipientPreviewInputs,
  right: RecipientPreviewInputs
) {
  return (
    left.category === right.category &&
    left.replyMode === right.replyMode &&
    left.selection.includeLinkedGuardians === right.selection.includeLinkedGuardians &&
    sameIds(left.selection.memberIds, right.selection.memberIds) &&
    sameIds(left.selection.parentIds, right.selection.parentIds) &&
    sameIds(left.selection.coachIds, right.selection.coachIds) &&
    sameIds(left.selection.groupIds, right.selection.groupIds) &&
    sameIds(left.selection.programIds, right.selection.programIds) &&
    left.selection.personalizationParentId === right.selection.personalizationParentId
  );
}

export function recipientSelectionActionLabel(
  selected: boolean,
  labels: { select: string; remove: string }
) {
  return selected ? labels.remove : labels.select;
}

export function personalizationPreviewIdentity(
  recipient: Pick<ResolvedRecipient, "displayName" | "emailNormalized">,
  missingEmailLabel: string
) {
  const email = recipient.emailNormalized?.trim() || missingEmailLabel;
  return `${recipient.displayName} · ${email}`;
}

export function shouldApplyInspectionResult(
  requestedSeq: number,
  latestSeq: number
) {
  return requestedSeq === latestSeq;
}
