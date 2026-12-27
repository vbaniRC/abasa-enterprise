/**
 * OWNER-only coach contact deletion rules.
 * Related members, logins, sessions, attendance, and financial records
 * are never removed as a side effect.
 */

import { isClubOwnerProfile } from "@/app/dashboard/_lib/authz-shared";

export type CoachDeleteActor = {
  role: string | null | undefined;
  is_owner: boolean | null | undefined;
};

export type CoachDeleteDependencies = {
  linkedMember: boolean;
  linkedLogin: boolean;
  scheduleReferences: number;
  scheduleAcceptances: number;
  locationLinks: number;
  attendanceRecords: number;
  notifications: number;
  trainingAssignments: number;
  compensationPresent: boolean;
};

export function canOwnerDeleteCoach(actor: CoachDeleteActor | null | undefined) {
  return Boolean(actor && isClubOwnerProfile(actor));
}

export function coachDeleteBlockers(
  dependencies: CoachDeleteDependencies
): string[] {
  const blockers: string[] = [];

  if (dependencies.linkedMember) {
    blockers.push(
      "This coach is linked to a member. Unlink the member first. Deleting a coach never deletes a member."
    );
  }

  if (dependencies.linkedLogin) {
    blockers.push(
      "This coach is linked to a login. Remove coach access and unlink the login first. The Auth account and profile stay in place."
    );
  }

  if (dependencies.trainingAssignments > 0) {
    blockers.push(
      "This coach has training-session assignments. Historical session records must stay intact."
    );
  }

  if (dependencies.scheduleReferences > 0) {
    blockers.push(
      "This coach is still referenced by a schedule. Clear those schedule links first."
    );
  }

  if (dependencies.scheduleAcceptances > 0) {
    blockers.push(
      "This coach has schedule acceptance records that must stay intact."
    );
  }

  if (dependencies.attendanceRecords > 0) {
    blockers.push(
      "This coach has attendance records. Attendance history cannot be deleted with the contact."
    );
  }

  if (dependencies.locationLinks > 0) {
    blockers.push(
      "This coach is still linked to one or more locations."
    );
  }

  if (dependencies.notifications > 0) {
    blockers.push(
      "This coach is still referenced by notifications."
    );
  }

  if (dependencies.compensationPresent) {
    blockers.push(
      "This coach has compensation or payroll fields. Clear those values first. Financial records are not deleted."
    );
  }

  return blockers;
}

export function decideCoachDeletion(input: {
  actor: CoachDeleteActor | null | undefined;
  managerClubId: string | null;
  coachClubId: string | null;
  confirmed: boolean;
  alreadyMissing: boolean;
  dependencies: CoachDeleteDependencies;
}):
  | { ok: true; action: "delete" | "already_deleted" }
  | { ok: false; message: string; blockers?: string[] } {
  if (!canOwnerDeleteCoach(input.actor)) {
    return {
      ok: false,
      message: "Only the club OWNER can permanently delete a coach.",
    };
  }

  if (!input.managerClubId) {
    return { ok: false, message: "Club not found." };
  }

  if (input.alreadyMissing) {
    return { ok: true, action: "already_deleted" };
  }

  if (!input.coachClubId || input.coachClubId !== input.managerClubId) {
    return { ok: false, message: "Coach not found." };
  }

  if (!input.confirmed) {
    return {
      ok: false,
      message: "Permanent deletion requires explicit confirmation.",
    };
  }

  const blockers = coachDeleteBlockers(input.dependencies);
  if (blockers.length > 0) {
    return {
      ok: false,
      message: blockers[0],
      blockers,
    };
  }

  return { ok: true, action: "delete" };
}

export function emptyCoachDeleteDependencies(): CoachDeleteDependencies {
  return {
    linkedMember: false,
    linkedLogin: false,
    scheduleReferences: 0,
    scheduleAcceptances: 0,
    locationLinks: 0,
    attendanceRecords: 0,
    notifications: 0,
    trainingAssignments: 0,
    compensationPresent: false,
  };
}
