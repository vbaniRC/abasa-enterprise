import type { CommunicationCategory } from "@/app/dashboard/communications/_lib/validation";

export const RECIPIENT_SEARCH_LIMIT = 25;
export const RECIPIENT_PREVIEW_PAGE_SIZE = 50;

export type RecipientSourceKind =
  | "member"
  | "parent"
  | "coach"
  | "group"
  | "program";

export type RecipientClassification =
  | "eligible"
  | "missing_email"
  | "invalid_email"
  | "duplicate"
  | "suppressed"
  | "unsubscribed"
  | "preference";

export type RecipientSelection = {
  memberIds: number[];
  parentIds: number[];
  coachIds: string[];
  groupIds: string[];
  programIds: string[];
  includeLinkedGuardians: boolean;
  personalizationParentId?: number | null;
};

export type PersonalizationParentOption = {
  id: number;
  firstName: string;
  lastName: string;
};

export type RecipientMemberRecord = {
  id: number;
  clubId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  active: boolean;
};

export type RecipientParentRecord = {
  id: number;
  clubId: string;
  firstName: string;
  lastName: string;
  email: string | null;
};

export type RecipientCoachRecord = {
  id: string;
  clubId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  active: boolean;
};

export type RecipientGroupRecord = {
  id: string;
  clubId: string;
  programId: string;
  name: string;
};

export type RecipientProgramRecord = {
  id: string;
  clubId: string;
  name: string;
};

export type RecipientMembershipLink = {
  memberId: number;
  groupId: string;
};

export type RecipientGuardianLink = {
  memberId: number;
  parentId: number;
};

export type RecipientPreferenceRecord = {
  emailNormalized: string;
  operationalAllowed: boolean;
  financialAllowed: boolean;
  marketingAllowed: boolean;
};

export type RecipientSuppressionRecord = {
  emailNormalized: string;
  reason: "bounce" | "complaint" | "unsubscribe" | "preference";
  category: CommunicationCategory | null;
};

export type RecipientDirectory = {
  clubId: string;
  members: RecipientMemberRecord[];
  parents: RecipientParentRecord[];
  coaches: RecipientCoachRecord[];
  groups: RecipientGroupRecord[];
  programs: RecipientProgramRecord[];
  memberships: RecipientMembershipLink[];
  guardians: RecipientGuardianLink[];
  preferences: RecipientPreferenceRecord[];
  suppressions: RecipientSuppressionRecord[];
};

export type ResolvedRecipient = {
  key: string;
  sourceKind: RecipientSourceKind;
  displayName: string;
  emailOriginal: string | null;
  emailNormalized: string | null;
  classification: RecipientClassification;
  memberId: number | null;
  parentId: number | null;
  coachId: string | null;
  groupId: string | null;
  programId: string | null;
  relatedMemberIds: number[];
  relatedMemberNames: string[];
  parentFirstName: string | null;
  parentLastName: string | null;
  memberFirstName: string | null;
  memberLastName: string | null;
  sharedAddress: boolean;
};

export type RecipientPreview = {
  category: CommunicationCategory;
  replyMode: "no_reply" | "reply_enabled";
  selectedEntityCount: number;
  uniqueEligibleCount: number;
  excludedCount: number;
  sharedAddressCount: number;
  relatedMemberCount: number;
  recipients: ResolvedRecipient[];
  personalizationParents: PersonalizationParentOption[];
  effectivePersonalizationParentId: number | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function emptyRecipientSelection(): RecipientSelection {
  return {
    memberIds: [],
    parentIds: [],
    coachIds: [],
    groupIds: [],
    programIds: [],
    includeLinkedGuardians: true,
    personalizationParentId: null,
  };
}

export function normalizeCommunicationEmail(value: string | null | undefined) {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return normalized ? normalized : null;
}

export function isValidCommunicationEmail(value: string | null | undefined) {
  const normalized = normalizeCommunicationEmail(value);
  return Boolean(normalized && EMAIL_PATTERN.test(normalized));
}

function uniqueNumbers(values: unknown) {
  if (!Array.isArray(values)) return [];
  const seen = new Set<number>();
  const result: number[] = [];
  for (const value of values) {
    const parsed = typeof value === "number" ? value : Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0 || seen.has(parsed)) continue;
    seen.add(parsed);
    result.push(parsed);
  }
  return result.sort((a, b) => a - b);
}

function uniqueUuids(values: unknown) {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const id = value.trim().toLowerCase();
    if (!UUID_PATTERN.test(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result.sort();
}

export function parseRecipientSelection(value: unknown): RecipientSelection {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    memberIds: uniqueNumbers(source.memberIds ?? source.member_ids),
    parentIds: uniqueNumbers(source.parentIds ?? source.parent_ids),
    coachIds: uniqueUuids(source.coachIds ?? source.coach_ids),
    groupIds: uniqueUuids(source.groupIds ?? source.group_ids),
    programIds: uniqueUuids(source.programIds ?? source.program_ids),
    includeLinkedGuardians:
      source.includeLinkedGuardians === false ||
      source.include_linked_guardians === false
        ? false
        : true,
    personalizationParentId: parsePersonalizationParentId(
      source.personalizationParentId ?? source.personalization_parent_id
    ),
  };
}

function parsePersonalizationParentId(value: unknown) {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

export function selectionEntityCount(selection: RecipientSelection) {
  return (
    selection.memberIds.length +
    selection.parentIds.length +
    selection.coachIds.length +
    selection.groupIds.length +
    selection.programIds.length
  );
}

export function selectionContainsClientEmails(value: unknown) {
  const raw = JSON.stringify(value ?? {});
  return /"email"/i.test(raw) || /@/.test(raw);
}

function fullName(first: string, last: string) {
  return `${first} ${last}`.trim();
}

function memberName(
  directory: RecipientDirectory,
  memberId: number
): string | null {
  const member = directory.members.find((row) => row.id === memberId);
  return member ? fullName(member.firstName, member.lastName) : null;
}

type Candidate = {
  sourceKind: RecipientSourceKind;
  displayName: string;
  emailOriginal: string | null;
  memberId: number | null;
  parentId: number | null;
  coachId: string | null;
  groupId: string | null;
  programId: string | null;
  relatedMemberIds: number[];
  parentFirstName: string | null;
  parentLastName: string | null;
  memberFirstName: string | null;
  memberLastName: string | null;
};

function sortIds(ids: number[]) {
  return Array.from(new Set(ids)).sort((a, b) => a - b);
}

export function assertSelectionBelongsToClub(
  selection: RecipientSelection,
  directory: RecipientDirectory
): { ok: true } | { ok: false; code: "cross_club" } {
  const memberIds = new Set(
    directory.members
      .filter((row) => row.clubId === directory.clubId)
      .map((row) => row.id)
  );
  const parentIds = new Set(
    directory.parents
      .filter((row) => row.clubId === directory.clubId)
      .map((row) => row.id)
  );
  const coachIds = new Set(
    directory.coaches
      .filter((row) => row.clubId === directory.clubId)
      .map((row) => row.id)
  );
  const groupIds = new Set(
    directory.groups
      .filter((row) => row.clubId === directory.clubId)
      .map((row) => row.id)
  );
  const programIds = new Set(
    directory.programs
      .filter((row) => row.clubId === directory.clubId)
      .map((row) => row.id)
  );

  if (selection.memberIds.some((id) => !memberIds.has(id))) {
    return { ok: false, code: "cross_club" };
  }
  if (selection.parentIds.some((id) => !parentIds.has(id))) {
    return { ok: false, code: "cross_club" };
  }
  if (selection.coachIds.some((id) => !coachIds.has(id))) {
    return { ok: false, code: "cross_club" };
  }
  if (selection.groupIds.some((id) => !groupIds.has(id))) {
    return { ok: false, code: "cross_club" };
  }
  if (selection.programIds.some((id) => !programIds.has(id))) {
    return { ok: false, code: "cross_club" };
  }
  return { ok: true };
}

function expandGroupMemberIds(
  selection: RecipientSelection,
  directory: RecipientDirectory
) {
  const selectedGroups = new Set(selection.groupIds);
  for (const group of directory.groups) {
    if (
      group.clubId === directory.clubId &&
      selection.programIds.includes(group.programId)
    ) {
      selectedGroups.add(group.id);
    }
  }

  const memberIds = new Set<number>();
  for (const link of directory.memberships) {
    if (!selectedGroups.has(link.groupId)) continue;
    const member = directory.members.find((row) => row.id === link.memberId);
    if (!member || member.clubId !== directory.clubId || !member.active) continue;
    memberIds.add(member.id);
  }
  return { selectedGroups, memberIds };
}

function linkedParentIds(
  memberIds: Iterable<number>,
  directory: RecipientDirectory
) {
  const wanted = new Set(memberIds);
  const parentIds = new Set<number>();
  for (const link of directory.guardians) {
    if (!wanted.has(link.memberId)) continue;
    const parent = directory.parents.find((row) => row.id === link.parentId);
    const member = directory.members.find((row) => row.id === link.memberId);
    if (!parent || parent.clubId !== directory.clubId) continue;
    if (!member || member.clubId !== directory.clubId) continue;
    parentIds.add(parent.id);
  }
  return parentIds;
}

function relatedMembersForParent(
  parentId: number,
  directory: RecipientDirectory,
  scopedMemberIds?: Set<number>
) {
  const ids: number[] = [];
  for (const link of directory.guardians) {
    if (link.parentId !== parentId) continue;
    if (scopedMemberIds && !scopedMemberIds.has(link.memberId)) continue;
    const member = directory.members.find((row) => row.id === link.memberId);
    if (!member || member.clubId !== directory.clubId) continue;
    ids.push(member.id);
  }
  return sortIds(ids);
}

function preferenceFor(
  email: string,
  directory: RecipientDirectory
): RecipientPreferenceRecord | null {
  return (
    directory.preferences.find((row) => row.emailNormalized === email) ?? null
  );
}

function suppressionFor(
  email: string,
  category: CommunicationCategory,
  directory: RecipientDirectory
): RecipientSuppressionRecord | null {
  const matches = directory.suppressions.filter((row) => {
    if (row.emailNormalized !== email) return false;
    return row.category == null || row.category === category;
  });
  return (
    matches.find((row) => row.reason === "unsubscribe") ??
    matches.find((row) => row.reason === "bounce" || row.reason === "complaint") ??
    matches[0] ??
    null
  );
}

function classifyEmail(
  emailOriginal: string | null,
  category: CommunicationCategory,
  directory: RecipientDirectory
): {
  emailNormalized: string | null;
  classification: RecipientClassification;
} {
  const emailNormalized = normalizeCommunicationEmail(emailOriginal);
  if (!emailNormalized) {
    return { emailNormalized: null, classification: "missing_email" };
  }
  if (!isValidCommunicationEmail(emailOriginal)) {
    return { emailNormalized, classification: "invalid_email" };
  }

  const suppression = suppressionFor(emailNormalized, category, directory);
  if (suppression?.reason === "unsubscribe") {
    return { emailNormalized, classification: "unsubscribed" };
  }
  if (suppression) {
    return { emailNormalized, classification: "suppressed" };
  }

  const preference = preferenceFor(emailNormalized, directory);
  if (category === "marketing") {
    if (!preference || preference.marketingAllowed !== true) {
      return { emailNormalized, classification: "preference" };
    }
  } else if (category === "financial") {
    if (preference && preference.financialAllowed === false) {
      return { emailNormalized, classification: "preference" };
    }
  } else if (preference && preference.operationalAllowed === false) {
    return { emailNormalized, classification: "preference" };
  }

  return { emailNormalized, classification: "eligible" };
}

function candidateKey(candidate: Candidate) {
  return [
    candidate.sourceKind,
    candidate.memberId ?? "",
    candidate.parentId ?? "",
    candidate.coachId ?? "",
    candidate.groupId ?? "",
    candidate.programId ?? "",
    candidate.emailOriginal ?? "",
  ].join(":");
}

export function resolveCommunicationRecipients(input: {
  clubId: string;
  category: CommunicationCategory;
  replyMode: "no_reply" | "reply_enabled";
  selection: RecipientSelection;
  directory: RecipientDirectory;
}):
  | { ok: true; preview: RecipientPreview }
  | { ok: false; code: "cross_club" | "invalid_personalization_parent" } {
  if (input.directory.clubId !== input.clubId) {
    return { ok: false, code: "cross_club" };
  }

  const owned = assertSelectionBelongsToClub(input.selection, input.directory);
  if (!owned.ok) {
    return { ok: false, code: "cross_club" };
  }

  const { selectedGroups, memberIds: expandedMemberIds } = expandGroupMemberIds(
    input.selection,
    input.directory
  );
  const selectedMemberIds = new Set(input.selection.memberIds);
  const audienceMemberIds = new Set<number>([
    ...Array.from(selectedMemberIds),
    ...Array.from(expandedMemberIds),
  ]);

  const parentIds = new Set(input.selection.parentIds);
  if (input.selection.includeLinkedGuardians) {
    for (const parentId of Array.from(linkedParentIds(audienceMemberIds, input.directory))) {
      parentIds.add(parentId);
    }
  }

  const candidates: Candidate[] = [];

  for (const memberId of input.selection.memberIds) {
    const member = input.directory.members.find((row) => row.id === memberId);
    if (!member) continue;
    candidates.push({
      sourceKind: "member",
      displayName: fullName(member.firstName, member.lastName),
      emailOriginal: member.email,
      memberId: member.id,
      parentId: null,
      coachId: null,
      groupId: null,
      programId: null,
      relatedMemberIds: [member.id],
      parentFirstName: null,
      parentLastName: null,
      memberFirstName: member.firstName,
      memberLastName: member.lastName,
    });
  }

  for (const memberId of Array.from(expandedMemberIds).sort((a, b) => a - b)) {
    if (selectedMemberIds.has(memberId)) continue;
    const member = input.directory.members.find((row) => row.id === memberId);
    if (!member) continue;
    const groupId =
      input.directory.memberships.find(
        (link) =>
          link.memberId === memberId && selectedGroups.has(link.groupId)
      )?.groupId ?? null;
    const group = groupId
      ? input.directory.groups.find((row) => row.id === groupId)
      : null;
    const sourceKind: RecipientSourceKind = input.selection.groupIds.includes(
      groupId ?? ""
    )
      ? "group"
      : "program";
    candidates.push({
      sourceKind,
      displayName: fullName(member.firstName, member.lastName),
      emailOriginal: member.email,
      memberId: member.id,
      parentId: null,
      coachId: null,
      groupId,
      programId: group?.programId ?? input.selection.programIds[0] ?? null,
      relatedMemberIds: [member.id],
      parentFirstName: null,
      parentLastName: null,
      memberFirstName: member.firstName,
      memberLastName: member.lastName,
    });
  }

  for (const parentId of Array.from(parentIds).sort((a, b) => a - b)) {
    const parent = input.directory.parents.find((row) => row.id === parentId);
    if (!parent) continue;
    const related = relatedMembersForParent(
      parent.id,
      input.directory,
      input.selection.parentIds.includes(parent.id) ? undefined : audienceMemberIds
    );
    const soleMember =
      related.length === 1
        ? input.directory.members.find((row) => row.id === related[0])
        : null;
    candidates.push({
      sourceKind: "parent",
      displayName: fullName(parent.firstName, parent.lastName),
      emailOriginal: parent.email,
      memberId: soleMember?.id ?? null,
      parentId: parent.id,
      coachId: null,
      groupId: null,
      programId: null,
      relatedMemberIds: related,
      parentFirstName: parent.firstName,
      parentLastName: parent.lastName,
      memberFirstName: soleMember?.firstName ?? null,
      memberLastName: soleMember?.lastName ?? null,
    });
  }

  for (const coachId of input.selection.coachIds) {
    const coach = input.directory.coaches.find((row) => row.id === coachId);
    if (!coach) continue;
    candidates.push({
      sourceKind: "coach",
      displayName: fullName(coach.firstName, coach.lastName),
      emailOriginal: coach.email,
      memberId: null,
      parentId: null,
      coachId: coach.id,
      groupId: null,
      programId: null,
      relatedMemberIds: [],
      parentFirstName: null,
      parentLastName: null,
      memberFirstName: null,
      memberLastName: null,
    });
  }

  const classified = candidates.map((candidate) => {
    const result = classifyEmail(
      candidate.emailOriginal,
      input.category,
      input.directory
    );
    return { candidate, ...result };
  });

  classified.sort((left, right) => {
    const leftEmail = left.emailNormalized ?? "";
    const rightEmail = right.emailNormalized ?? "";
    if (leftEmail !== rightEmail) return leftEmail.localeCompare(rightEmail);
    if (left.candidate.sourceKind !== right.candidate.sourceKind) {
      return left.candidate.sourceKind.localeCompare(right.candidate.sourceKind);
    }
    return left.candidate.displayName.localeCompare(right.candidate.displayName);
  });

  const eligibleByEmail = new Map<string, ResolvedRecipient>();
  const recipients: ResolvedRecipient[] = [];

  for (const row of classified) {
    const relatedMemberNames = row.candidate.relatedMemberIds
      .map((id) => memberName(input.directory, id))
      .filter((name): name is string => Boolean(name));

    const resolved: ResolvedRecipient = {
      key: candidateKey(row.candidate),
      sourceKind: row.candidate.sourceKind,
      displayName: row.candidate.displayName,
      emailOriginal: row.candidate.emailOriginal,
      emailNormalized: row.emailNormalized,
      classification: row.classification,
      memberId: row.candidate.memberId,
      parentId: row.candidate.parentId,
      coachId: row.candidate.coachId,
      groupId: row.candidate.groupId,
      programId: row.candidate.programId,
      relatedMemberIds: row.candidate.relatedMemberIds,
      relatedMemberNames,
      parentFirstName: row.candidate.parentFirstName,
      parentLastName: row.candidate.parentLastName,
      memberFirstName: row.candidate.memberFirstName,
      memberLastName: row.candidate.memberLastName,
      sharedAddress: row.candidate.relatedMemberIds.length > 1,
    };

    if (
      resolved.classification === "eligible" &&
      resolved.emailNormalized &&
      eligibleByEmail.has(resolved.emailNormalized)
    ) {
      const existing = eligibleByEmail.get(resolved.emailNormalized)!;
      existing.relatedMemberIds = sortIds([
        ...existing.relatedMemberIds,
        ...resolved.relatedMemberIds,
      ]);
      existing.relatedMemberNames = existing.relatedMemberIds
        .map((id) => memberName(input.directory, id))
        .filter((name): name is string => Boolean(name));
      existing.sharedAddress = existing.relatedMemberIds.length > 1;
      if (existing.relatedMemberIds.length !== 1) {
        existing.memberFirstName = null;
        existing.memberLastName = null;
        existing.memberId = existing.relatedMemberIds.length === 1 ? existing.memberId : null;
      }
      if (existing.parentId && resolved.parentId && existing.parentId !== resolved.parentId) {
        existing.parentFirstName = null;
        existing.parentLastName = null;
      }
      recipients.push({
        ...resolved,
        classification: "duplicate",
      });
      continue;
    }

    if (resolved.classification === "eligible" && resolved.emailNormalized) {
      eligibleByEmail.set(resolved.emailNormalized, resolved);
    }
    recipients.push(resolved);
  }

  const personalization = resolvePersonalizationParent(input.selection, input.directory);
  if (!personalization.ok) {
    return { ok: false, code: "invalid_personalization_parent" };
  }
  applyPersonalizationParent(recipients, input.selection, personalization.parent);

  const uniqueEligibleCount = recipients.filter(
    (row) => row.classification === "eligible"
  ).length;
  const excludedCount = recipients.filter(
    (row) => row.classification !== "eligible"
  ).length;
  const sharedAddressCount = recipients.filter(
    (row) => row.classification === "eligible" && row.sharedAddress
  ).length;
  const relatedMemberCount = new Set(
    recipients.flatMap((row) => row.relatedMemberIds)
  ).size;

  return {
    ok: true,
    preview: {
      category: input.category,
      replyMode: input.replyMode,
      selectedEntityCount: selectionEntityCount(input.selection),
      uniqueEligibleCount,
      excludedCount,
      sharedAddressCount,
      relatedMemberCount,
      recipients,
      personalizationParents: personalization.options,
      effectivePersonalizationParentId: personalization.parent?.id ?? null,
    },
  };
}

export function linkedParentsForSelectedMember(
  selection: RecipientSelection,
  directory: RecipientDirectory
): PersonalizationParentOption[] {
  if (selection.memberIds.length !== 1) return [];
  const memberId = selection.memberIds[0];
  const member = directory.members.find(
    (row) => row.id === memberId && row.clubId === directory.clubId
  );
  if (!member) return [];

  const parentIds = new Set(
    directory.guardians
      .filter((link) => link.memberId === memberId)
      .map((link) => link.parentId)
  );
  return directory.parents
    .filter((parent) => parentIds.has(parent.id) && parent.clubId === directory.clubId)
    .map((parent) => ({
      id: parent.id,
      firstName: parent.firstName,
      lastName: parent.lastName,
    }))
    .sort((left, right) => left.id - right.id);
}

export function resolvePersonalizationParent(
  selection: RecipientSelection,
  directory: RecipientDirectory
):
  | {
      ok: true;
      parent: RecipientParentRecord | null;
      options: PersonalizationParentOption[];
    }
  | { ok: false; code: "invalid_personalization_parent" } {
  const options = linkedParentsForSelectedMember(selection, directory);
  const requested = selection.personalizationParentId ?? null;

  if (requested != null) {
    if (selection.memberIds.length !== 1) {
      return { ok: false, code: "invalid_personalization_parent" };
    }
    const parent = directory.parents.find(
      (row) => row.id === requested && row.clubId === directory.clubId
    );
    if (!parent || !options.some((option) => option.id === requested)) {
      return { ok: false, code: "invalid_personalization_parent" };
    }
    return { ok: true, parent, options };
  }

  if (options.length === 1) {
    const parent = directory.parents.find((row) => row.id === options[0].id) ?? null;
    return { ok: true, parent, options };
  }

  return { ok: true, parent: null, options };
}

function applyPersonalizationParent(
  recipients: ResolvedRecipient[],
  selection: RecipientSelection,
  parent: RecipientParentRecord | null
) {
  if (!parent || selection.memberIds.length !== 1) return;
  const memberId = selection.memberIds[0];
  for (const recipient of recipients) {
    if (recipient.parentId != null) continue;
    if (recipient.memberId !== memberId) continue;
    if (recipient.relatedMemberIds.length !== 1 || recipient.sharedAddress) continue;
    recipient.parentFirstName = parent.firstName;
    recipient.parentLastName = parent.lastName;
  }
}
