export type MembersSafeResetPreflight = {
  ok: true;
  clubName: string;
  totalMembers: number;
  eligibleForDeletion: number;
  requiringDeactivation: number;
  blockedByOtherDependencies: number;
  parentRelationshipsAffected: number;
  groupMembershipsAffected: number;
  historicalTrainingRelationshipsPreserved: number;
  financialRecordsRequiringProtection: number;
  fingerprint: string;
  writesEnabled: boolean;
  constraintsVerified: true;
};

export type MembersSafeResetFailure = {
  ok: false;
  message: string;
  code?: string;
};

export type MembersSafeResetPreflightResult =
  | MembersSafeResetPreflight
  | MembersSafeResetFailure;

export type MembersSafeResetExecuteResult =
  | {
      ok: true;
      message: string;
      deletedCount: number;
      deactivatedCount: number;
      retainedProtectedCount: number;
      photoCleanupIncomplete: boolean;
    }
  | MembersSafeResetFailure;
