import {
  emptyRecipientSelection,
  type RecipientSelection,
} from "@/app/dashboard/communications/_lib/recipients";

const MEMBER_ID_PATTERN = /^[1-9][0-9]*$/;

export function parseMemberComposeId(
  value: string | string[] | null | undefined
): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = String(raw ?? "").trim();
  if (!MEMBER_ID_PATTERN.test(trimmed)) {
    return null;
  }
  const memberId = Number(trimmed);
  return Number.isSafeInteger(memberId) ? memberId : null;
}

export function memberComposeSelection(memberId: number): RecipientSelection {
  return {
    ...emptyRecipientSelection(),
    memberIds: [memberId],
    includeLinkedGuardians: false,
  };
}

export function memberComposeSelectionIsIsolated(
  selection: RecipientSelection,
  memberId: number
) {
  return (
    selection.memberIds.length === 1 &&
    selection.memberIds[0] === memberId &&
    selection.parentIds.length === 0 &&
    selection.coachIds.length === 0 &&
    selection.groupIds.length === 0 &&
    selection.programIds.length === 0 &&
    selection.includeLinkedGuardians === false
  );
}
