/**
 * Members Import 1.8 general authorization.
 *
 * The flag is read by dynamic key so a build cannot inline it.
 * Absent, empty, or any value other than "1" keeps general live import off.
 * The emergency stop wins over the enable flag.
 *
 * This does not open private.member_import_settings. The database kill switch
 * remains inside import_members_batch.
 */

export type GeneralMemberImportMode = {
  enabled: boolean;
  emergencyStop: boolean;
};

export function readGeneralMemberImportMode(
  env: Record<string, string | undefined>
): GeneralMemberImportMode {
  const enabledKey = "ABASA_GENERAL_MEMBER_IMPORT";
  const stopKey = "ABASA_MEMBER_IMPORT_EMERGENCY_STOP";
  return {
    enabled: env[enabledKey] === "1",
    emergencyStop: env[stopKey] === "1",
  };
}

export type MemberImportLiveGate = "emergency_stop" | "general" | "legacy" | "refused";

/**
 * Emergency stop wins over both modes. General mode needs the production host
 * and environment, and does not need the 30-minute legacy window. Legacy mode
 * still needs that window. Anything else is refused before the RPC.
 */
export function resolveMemberImportLiveGate(input: {
  general: GeneralMemberImportMode;
  trustedHostPassed: boolean;
  environmentMatched: boolean;
  legacyActive: boolean;
}): MemberImportLiveGate {
  if (input.general.emergencyStop) return "emergency_stop";
  if (
    input.general.enabled &&
    input.trustedHostPassed &&
    input.environmentMatched
  ) {
    return "general";
  }
  if (input.legacyActive) return "legacy";
  return "refused";
}
