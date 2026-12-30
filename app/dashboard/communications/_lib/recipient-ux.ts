import type { ResolvedRecipient } from "@/app/dashboard/communications/_lib/recipients";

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
