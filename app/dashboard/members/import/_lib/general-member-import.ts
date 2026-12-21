/**
 * Members Import 1.8 general authorization.
 *
 * The flag is read by dynamic key so a build cannot inline it.
 * Absent, empty, or any value other than "1" keeps general live import off.
 * The emergency stop wins over the enable flag.
 *
 * General LIVE also requires a server-owned window. The start is
 * ABASA_PRODUCTION_LIVE_IMPORT_AUTHORIZED_AT and the end is the existing
 * ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT. A future expiry alone is not
 * enough, because it does not say when authorization began. Both values are
 * read from the server environment. The application never reads them from
 * client JSON, never writes them, and never moves them forward. Changing
 * them requires a new production environment value. The span must be greater
 * than zero and at most 30 minutes. Server time must be at or after the
 * start and strictly before the expiry.
 *
 * This does not open private.member_import_settings. The database kill switch
 * is private.member_import_settings.emergency_stop, read inside
 * import_members_batch. A Vercel variable is not visible to PostgreSQL.
 * Club import also requires private.member_import_club_grants for that club.
 * The legacy writes_enabled flag stays false and is not the general path.
 * The effective import window is the shorter of this application window and
 * the PostgreSQL club-grant expiry.
 */

import { IMPORT_AUTHORIZATION_EXPIRED_MESSAGE } from "./import-error-text";
import { PRODUCTION_LIVE_MAX_WINDOW_MS } from "./production-live-authorization";
import { parseExplicitUtcExpiration } from "./test-live-import";

export const IMPORT_AUTHORIZATION_INACTIVE_MESSAGE =
  "Member import authorization is not active. No members were inserted.";

export type GeneralMemberImportMode = {
  enabled: boolean;
  emergencyStop: boolean;
};

export type GeneralLiveWindowState =
  | "missing"
  | "invalid"
  | "too_long"
  | "not_started"
  | "expired"
  | "active";

export function readGeneralLiveWindowEnv(
  env: Record<string, string | undefined>
): { authorizedAt: string | undefined; expiresAt: string | undefined } {
  const startKey = "ABASA_PRODUCTION_LIVE_IMPORT_AUTHORIZED_AT";
  const expiresKey = "ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT";
  return {
    authorizedAt: env[startKey],
    expiresAt: env[expiresKey],
  };
}

/**
 * Fail closed unless both timestamps parse and the declared span is a
 * positive duration of at most 30 minutes. `now` is the server clock.
 */
export function evaluateGeneralLiveWindow(
  input: { authorizedAt: string | undefined; expiresAt: string | undefined },
  now: Date
): GeneralLiveWindowState {
  if (typeof input.authorizedAt !== "string" || typeof input.expiresAt !== "string") {
    return "missing";
  }
  const start = parseExplicitUtcExpiration(input.authorizedAt);
  const expiry = parseExplicitUtcExpiration(input.expiresAt);
  if (start === null || expiry === null) return "invalid";
  const span = expiry - start;
  if (!Number.isFinite(span) || span <= 0) return "invalid";
  if (span > PRODUCTION_LIVE_MAX_WINDOW_MS) return "too_long";
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return "invalid";
  if (nowMs < start) return "not_started";
  if (nowMs >= expiry) return "expired";
  return "active";
}

export function generalLiveWindowRefusal(state: GeneralLiveWindowState): {
  code: "authorization_expired" | "authorization_inactive";
  message: string;
} | null {
  if (state === "active") return null;
  if (state === "expired") {
    return {
      code: "authorization_expired",
      message: IMPORT_AUTHORIZATION_EXPIRED_MESSAGE,
    };
  }
  return {
    code: "authorization_inactive",
    message: IMPORT_AUTHORIZATION_INACTIVE_MESSAGE,
  };
}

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
 * Emergency stop wins over both modes. General mode needs the production host,
 * the production project, and its own start-and-expiry window. It does not
 * accept the legacy rule that any expiry within 30 minutes of now is enough.
 * A general flag without that window does not become general authorization.
 * Legacy mode still uses its own window. Anything else is refused before the RPC.
 */
export function resolveMemberImportLiveGate(input: {
  general: GeneralMemberImportMode;
  trustedHostPassed: boolean;
  environmentMatched: boolean;
  legacyActive: boolean;
  /** True only for a parsed window of at most 30 minutes that contains `now`. */
  generalWindowActive: boolean;
}): MemberImportLiveGate {
  if (input.general.emergencyStop) return "emergency_stop";
  if (
    input.general.enabled &&
    input.generalWindowActive &&
    input.trustedHostPassed &&
    input.environmentMatched
  ) {
    return "general";
  }
  if (input.legacyActive) return "legacy";
  return "refused";
}
