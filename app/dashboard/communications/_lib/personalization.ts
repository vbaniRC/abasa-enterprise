import {
  COMMUNICATION_PLACEHOLDERS,
  findUnknownPlaceholders,
} from "@/app/dashboard/communications/_lib/placeholders";
import type { ResolvedRecipient } from "@/app/dashboard/communications/_lib/recipients";

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;

export const NEUTRAL_PERSONALIZATION = {
  member_first_name: "Member",
  member_last_name: "",
  parent_first_name: "Guardian",
  parent_last_name: "",
} as const;

export type PersonalizationValues = {
  club_name: string;
  member_first_name: string;
  member_last_name: string;
  parent_first_name: string;
  parent_last_name: string;
  usedNeutralMemberFallback: boolean;
  usedNeutralParentFallback: boolean;
};

export function personalizationValuesForRecipient(
  recipient: ResolvedRecipient,
  clubName: string
): PersonalizationValues {
  const uniqueMembers = recipient.relatedMemberIds.length;
  const memberSafe =
    uniqueMembers === 1 &&
    Boolean(recipient.memberFirstName || recipient.memberLastName);
  const parentSafe = Boolean(
    recipient.parentFirstName || recipient.parentLastName
  );

  return {
    club_name: clubName,
    member_first_name: memberSafe
      ? recipient.memberFirstName || NEUTRAL_PERSONALIZATION.member_first_name
      : NEUTRAL_PERSONALIZATION.member_first_name,
    member_last_name: memberSafe
      ? recipient.memberLastName || NEUTRAL_PERSONALIZATION.member_last_name
      : NEUTRAL_PERSONALIZATION.member_last_name,
    parent_first_name: parentSafe
      ? recipient.parentFirstName || NEUTRAL_PERSONALIZATION.parent_first_name
      : NEUTRAL_PERSONALIZATION.parent_first_name,
    parent_last_name: parentSafe
      ? recipient.parentLastName || NEUTRAL_PERSONALIZATION.parent_last_name
      : NEUTRAL_PERSONALIZATION.parent_last_name,
    usedNeutralMemberFallback: !memberSafe,
    usedNeutralParentFallback: !parentSafe,
  };
}

export function renderRecipientPlaceholders(
  value: string,
  values: PersonalizationValues
) {
  const unknown = findUnknownPlaceholders(value);
  if (unknown.length > 0) {
    return String(value ?? "");
  }

  return String(value ?? "").replace(PLACEHOLDER_PATTERN, (full, rawKey: string) => {
    const key = rawKey.trim();
    if (!(COMMUNICATION_PLACEHOLDERS as readonly string[]).includes(key)) {
      return full;
    }
    const rendered = values[key as keyof PersonalizationValues];
    return typeof rendered === "string" ? rendered : full;
  });
}
