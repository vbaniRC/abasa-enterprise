/**
 * Fail-closed gate for a future auxiliary-only live import.
 * Dry-run stays the default. A blocked live request never becomes a dry-run.
 * This module does not enable either write gate.
 */

export const TEST_LIVE_IMPORT_CONFIRMATION = "CONFIRM TEST LIVE IMPORT";

/** Server-only opt-in. Absent or any other value keeps the test live path closed. */
export const TEST_LIVE_IMPORT_OPT_IN = "1";

/** Maximum time from the server clock until an absolute UTC expiration. */
export const TEST_LIVE_IMPORT_MAX_WINDOW_MS = 30 * 60 * 1000;

const EXPLICIT_UTC_EXPIRATION =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

export function readTestOnlyLiveImportOptIn(
  env: Record<string, string | undefined>
): string | undefined {
  const key = "ABASA_TEST_LIVE_IMPORT";
  const value = env[key];
  return typeof value === "string" ? value : undefined;
}

export function readTestOnlyLiveImportExpiresAt(
  env: Record<string, string | undefined>
): string | undefined {
  const key = "ABASA_TEST_LIVE_IMPORT_EXPIRES_AT";
  const value = env[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * Accept only YYYY-MM-DDTHH:mm:ss[.sss]Z.
 * Offsets, date-only values, and timestamps without Z are ambiguous and rejected.
 * Impossible calendar dates are rejected rather than normalized.
 */
export function parseExplicitUtcExpiration(
  value: string | null | undefined
): number | null {
  if (typeof value !== "string") return null;
  const match = EXPLICIT_UTC_EXPIRATION.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? "";
  const millis = Number(fraction.padEnd(3, "0") || "0");
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    millis > 999
  ) {
    return null;
  }
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  const parsed = new Date(utc);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day ||
    parsed.getUTCHours() !== hour ||
    parsed.getUTCMinutes() !== minute ||
    parsed.getUTCSeconds() !== second ||
    parsed.getUTCMilliseconds() !== millis
  ) {
    return null;
  }
  return utc;
}

const AUXILIARY_TEST_VERCEL_HOST = "abasa-enterprise-libv.vercel.app";
const AUXILIARY_TEST_SUPABASE_HOST = "ijyajlyxwdqmmyghsyrb.supabase.co";
const AUXILIARY_TEST_VERCEL_PROJECT_ID = "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C";

export function readTestLiveImportServerEnv(
  env: Record<string, string | undefined>
): {
  vercelEnv: string | undefined;
  vercelProjectProductionUrl: string | undefined;
  supabaseUrl: string | undefined;
  vercelProjectId: string | undefined;
  testLiveImportOptIn: string | undefined;
  testLiveImportExpiresAt: string | undefined;
} {
  return {
    vercelEnv: env["VERCEL_ENV"],
    vercelProjectProductionUrl: env["VERCEL_PROJECT_PRODUCTION_URL"],
    supabaseUrl: env["NEXT_PUBLIC_SUPABASE_URL"],
    vercelProjectId: env["VERCEL_PROJECT_ID"],
    testLiveImportOptIn: readTestOnlyLiveImportOptIn(env),
    testLiveImportExpiresAt: readTestOnlyLiveImportExpiresAt(env),
  };
}

export type TestLiveImportBlockReason =
  | "not_test_environment"
  | "not_owner"
  | "confirmation_missing"
  | "application_gate_disabled"
  | "database_gate_disabled"
  | "preflight_failed";

export type TestLiveImportDecision =
  | { allowed: true }
  | { allowed: false; code: "blocked"; reason: TestLiveImportBlockReason; message: string };

const BLOCKED_MESSAGE: Record<TestLiveImportBlockReason, string> = {
  not_test_environment:
    "BLOCKED: this deployment is not the auxiliary test application.",
  not_owner: "BLOCKED: club owner authorization is required.",
  confirmation_missing:
    "BLOCKED: explicit test live import confirmation is required.",
  application_gate_disabled:
    "BLOCKED: the application import write gate is disabled.",
  database_gate_disabled:
    "BLOCKED: the database import write gate is disabled.",
  preflight_failed:
    "BLOCKED: preflight refused unresolved duplicates or invalid selected rows.",
};

/**
 * Project identity is VERCEL_PROJECT_PRODUCTION_URL, not the request host.
 * Vercel sets that variable to the auxiliary canonical domain on every
 * deployment of that project, including a unique deployment URL.
 * Another project's unique vercel.app host has a different production domain
 * and does not match.
 */
export function isAuxiliaryTestLiveImportContext(env: {
  vercelProjectProductionUrl: string | null | undefined;
  supabaseUrl: string | null | undefined;
}): boolean {
  if (env.vercelProjectProductionUrl !== AUXILIARY_TEST_VERCEL_HOST) {
    return false;
  }
  try {
    return (
      new URL(env.supabaseUrl ?? "").hostname === AUXILIARY_TEST_SUPABASE_HOST
    );
  } catch {
    return false;
  }
}

/**
 * Application gate for the auxiliary production deployment only.
 * The global IMPORT_PRODUCTION_WRITES_ENABLED constant is not changed.
 * Preview, development, custom, and missing Vercel environments return false.
 * Missing identity, the wrong project, a missing opt-in, or a missing,
 * invalid, expired, or too-distant UTC expiration also return false.
 *
 * The expiration is an absolute timestamp from server configuration.
 * Redeploying does not move it. This rejects new requests after the
 * deadline. It does not cancel a request that already passed this check,
 * and it does not retire an old deployment URL.
 *
 * `now` is the server clock. Callers must not pass a client timestamp.
 */
export function isTestOnlyApplicationGateEnabled(
  env: {
    vercelEnv: string | null | undefined;
    vercelProjectProductionUrl: string | null | undefined;
    supabaseUrl: string | null | undefined;
    vercelProjectId: string | null | undefined;
    testLiveImportOptIn: string | null | undefined;
    testLiveImportExpiresAt: string | null | undefined;
  },
  now: Date = new Date()
): boolean {
  if (env.vercelEnv !== "production") return false;
  if (env.vercelProjectId !== AUXILIARY_TEST_VERCEL_PROJECT_ID) return false;
  if (env.testLiveImportOptIn !== TEST_LIVE_IMPORT_OPT_IN) return false;
  if (!isAuxiliaryTestLiveImportContext(env)) return false;
  const expiresAt = parseExplicitUtcExpiration(env.testLiveImportExpiresAt);
  if (expiresAt === null) return false;
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return false;
  const remaining = expiresAt - nowMs;
  return remaining > 0 && remaining <= TEST_LIVE_IMPORT_MAX_WINDOW_MS;
}

export function isAuthorizedImportOwner(access: {
  canManageClub: boolean;
  isOwner: boolean;
  role: string | null | undefined;
}): boolean {
  return (
    access.canManageClub &&
    (access.isOwner === true || access.role === "owner")
  );
}

/**
 * databaseWritesEnabled false blocks before any RPC.
 * "enforced_by_rpc" is allowed only so import_members_batch can apply its own
 * fail-closed gate. It does not treat an unknown gate as enabled.
 */
export function evaluateTestLiveImportRequest(input: {
  testEnvironment: boolean;
  canManageClub: boolean;
  isOwner: boolean;
  role: string | null | undefined;
  applicationWritesEnabled: boolean;
  databaseWritesEnabled: boolean | "enforced_by_rpc";
  confirmation: string | null | undefined;
}): TestLiveImportDecision {
  const blocked = (reason: TestLiveImportBlockReason): TestLiveImportDecision => ({
    allowed: false,
    code: "blocked",
    reason,
    message: BLOCKED_MESSAGE[reason],
  });

  if (!input.testEnvironment) return blocked("not_test_environment");
  if (
    !isAuthorizedImportOwner({
      canManageClub: input.canManageClub,
      isOwner: input.isOwner,
      role: input.role,
    })
  ) {
    return blocked("not_owner");
  }
  if (input.confirmation !== TEST_LIVE_IMPORT_CONFIRMATION) {
    return blocked("confirmation_missing");
  }
  if (input.applicationWritesEnabled !== true) {
    return blocked("application_gate_disabled");
  }
  if (input.databaseWritesEnabled === false) {
    return blocked("database_gate_disabled");
  }
  return { allowed: true };
}

export function isBlockedTestLiveImport(
  decision: TestLiveImportDecision
): decision is Extract<TestLiveImportDecision, { allowed: false }> {
  return decision.allowed === false;
}

export function blockTestLiveImportResult(input: {
  ok: boolean;
  persisted: boolean;
  code?: string;
  message?: string;
}): TestLiveImportDecision {
  if (input.ok && input.persisted) return { allowed: true };
  if (input.code === "writes_disabled") {
    return {
      allowed: false,
      code: "blocked",
      reason: "database_gate_disabled",
      message: BLOCKED_MESSAGE.database_gate_disabled,
    };
  }
  return {
    allowed: false,
    code: "blocked",
    reason: "preflight_failed",
    message: input.message?.startsWith("BLOCKED:")
      ? input.message
      : `BLOCKED: ${input.message || BLOCKED_MESSAGE.preflight_failed}`,
  };
}
