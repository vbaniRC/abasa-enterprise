/**
 * Manual Add Parent duplicate rules, matching Parents Import 1.3.
 * Email is an identity match inside the club. Phone is a possible duplicate
 * and needs manager confirmation. Names alone never merge parents.
 */

import {
  normalizeParentEmail,
  reliableParentPhoneKey,
} from "./parent-input";

export type ParentCreateCandidate = {
  id: number;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
};

export type ParentCreateDuplicateKind =
  | "new"
  | "existing"
  | "possible_duplicate"
  | "identity_conflict";

export type ParentCreateDuplicateMatch = {
  kind: ParentCreateDuplicateKind;
  emailMatches: ParentCreateCandidate[];
  phoneMatches: ParentCreateCandidate[];
};

export const PARENT_EMAIL_EXISTS_MESSAGE =
  "A parent with this email already exists in this club. Select that parent instead.";

export const PARENT_EMAIL_CONFLICT_MESSAGE =
  "More than one parent in this club already uses this email. Select the existing parent instead of creating another.";

export const PARENT_PHONE_CONFIRM_MESSAGE =
  "This phone matches an existing parent in this club. A shared family phone is not proof of the same person. Confirm before creating another parent, or use the existing profile.";

export function matchParentCreateDuplicates(
  input: { email: string | null; phone: string | null },
  parents: ParentCreateCandidate[]
): ParentCreateDuplicateMatch {
  const email = normalizeParentEmail(input.email);
  const phone = reliableParentPhoneKey(input.phone);
  const emailMatches = email
    ? parents.filter((parent) => normalizeParentEmail(parent.email) === email)
    : [];
  const phoneMatches = phone
    ? parents.filter((parent) => reliableParentPhoneKey(parent.phone) === phone)
    : [];

  if (emailMatches.length > 1) {
    return { kind: "identity_conflict", emailMatches, phoneMatches };
  }

  if (emailMatches.length === 1) {
    return { kind: "existing", emailMatches, phoneMatches };
  }

  if (phoneMatches.length > 0) {
    return { kind: "possible_duplicate", emailMatches, phoneMatches };
  }

  return { kind: "new", emailMatches, phoneMatches };
}

export function sharedPhoneConfirmationAccepted(input: {
  phone: string | null;
  sharedPhoneConfirmed?: unknown;
  sharedPhoneConfirmedPhone?: unknown;
}): boolean {
  if (input.sharedPhoneConfirmed !== true) {
    return false;
  }

  const submitted = reliableParentPhoneKey(input.phone);
  const confirmed = reliableParentPhoneKey(
    typeof input.sharedPhoneConfirmedPhone === "string"
      ? input.sharedPhoneConfirmedPhone
      : null
  );

  return submitted !== null && submitted === confirmed;
}

export function decideParentCreateDuplicates(input: {
  match: ParentCreateDuplicateMatch;
  sharedPhoneConfirmed?: boolean;
}):
  | { ok: true }
  | {
      ok: false;
      message: string;
      kind: Exclude<ParentCreateDuplicateKind, "new">;
      existingParentId?: number;
      candidates: ParentCreateCandidate[];
    } {
  if (input.match.kind === "identity_conflict") {
    return {
      ok: false,
      message: PARENT_EMAIL_CONFLICT_MESSAGE,
      kind: "identity_conflict",
      candidates: input.match.emailMatches,
    };
  }

  if (input.match.kind === "existing") {
    return {
      ok: false,
      message: PARENT_EMAIL_EXISTS_MESSAGE,
      kind: "existing",
      existingParentId: input.match.emailMatches[0]?.id,
      candidates: input.match.emailMatches,
    };
  }

  if (
    input.match.kind === "possible_duplicate" &&
    input.sharedPhoneConfirmed !== true
  ) {
    return {
      ok: false,
      message: PARENT_PHONE_CONFIRM_MESSAGE,
      kind: "possible_duplicate",
      candidates: input.match.phoneMatches,
    };
  }

  return { ok: true };
}
