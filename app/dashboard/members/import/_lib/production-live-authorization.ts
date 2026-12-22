/**
 * Server-side production live-import authorization.
 * Missing, invalid, or expired configuration refuses the request.
 * The expiration is an absolute UTC timestamp read from server configuration.
 * After it passes, new requests stop without another deployment.
 * This does not close private.member_import_settings.
 */

import { isValidImportRunId } from "./idempotency";
import type { ImportMemberPersistPayload } from "./types";
import { parseExplicitUtcExpiration } from "./test-live-import";

export const PRODUCTION_LIVE_PROJECT_ID = "prj_VPuVrAsGtUJHM5b25eejXbtJAvDY";
export const PRODUCTION_SUPABASE_HOST = "grvomwpejsgokxcandkr.supabase.co";
export const CANONICAL_PRODUCTION_HOST = "a-basa.com";
export const WWW_PRODUCTION_HOST = "www.a-basa.com";

const AUTHORIZED_PRODUCTION_HOSTS = new Set([
  CANONICAL_PRODUCTION_HOST,
  WWW_PRODUCTION_HOST,
]);

export function isAuthorizedProductionHost(
  host: string | null | undefined
): boolean {
  return typeof host === "string" && AUTHORIZED_PRODUCTION_HOSTS.has(host);
}

export const PRODUCTION_LIVE_MAX_WINDOW_MS = 30 * 60 * 1000;

const APPROVED_PRODUCTION_LIVE_MEMBERS = [
  {
    first_name: "Lara",
    last_name: "Izmislic",
    external_code: "WIZ2-TEST-003",
  },
  {
    first_name: "Niko",
    last_name: "Probic",
    external_code: "WIZ2-TEST-004",
  },
] as const;

export type ProductionLiveAuthorizationEnv = {
  vercelEnv: string | undefined;
  vercelProjectId: string | undefined;
  supabaseUrl: string | undefined;
  expiresAt: string | undefined;
};

export type ProductionLiveHostRefusal =
  | "HOST_MISMATCH"
  | "HOST_UNTRUSTED"
  | "HOST_AMBIGUOUS";

export type ProductionLiveAuthorizationReason =
  | "authorized"
  | ProductionLiveHostRefusal
  | "AUTHORIZATION_EXPIRED"
  | "AUTHORIZATION_DISABLED"
  | "PAYLOAD_NOT_APPROVED"
  | "USER_UNAUTHORIZED"
  | "DATABASE_GATE_CLOSED"
  | "OTHER_AUTHORIZATION_FAILURE";

export type ProductionLiveAuthorizationDecision = {
  active: boolean;
  reason: ProductionLiveAuthorizationReason;
  trustedHostPassed: boolean;
  expiryPassed: boolean;
  environmentMatched: boolean;
};

type HeaderList = {
  get(name: string): string | null;
};

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]+$/;
const REFUSAL_REASONS = new Set<ProductionLiveAuthorizationReason>([
  "HOST_MISMATCH",
  "HOST_UNTRUSTED",
  "HOST_AMBIGUOUS",
  "AUTHORIZATION_EXPIRED",
  "AUTHORIZATION_DISABLED",
  "PAYLOAD_NOT_APPROVED",
  "USER_UNAUTHORIZED",
  "DATABASE_GATE_CLOSED",
  "OTHER_AUTHORIZATION_FAILURE",
]);

export function readProductionLiveAuthorizationEnv(
  env: Record<string, string | undefined>
): ProductionLiveAuthorizationEnv {
  const expiresKey = "ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT";
  return {
    vercelEnv: env["VERCEL_ENV"],
    vercelProjectId: env["VERCEL_PROJECT_ID"],
    supabaseUrl: env["SUPABASE_URL"] ?? env["NEXT_PUBLIC_SUPABASE_URL"],
    expiresAt: env[expiresKey],
  };
}

function productionHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

type ParsedHost =
  | { kind: "missing" }
  | { kind: "malformed" }
  | { kind: "host"; value: string };

/**
 * One hostname token. Ports, lists, and punctuation outside DNS labels are
 * ambiguous and are not trimmed into a trusted value.
 */
function parsePlatformHost(raw: string | null): ParsedHost {
  if (raw == null) return { kind: "missing" };
  const host = raw.trim().toLowerCase();
  if (host.length === 0) return { kind: "missing" };
  if (!HOST_LABEL.test(host) || host.includes("..")) return { kind: "malformed" };
  return { kind: "host", value: host };
}

function parseOriginHost(raw: string | null): ParsedHost {
  if (raw == null || raw.trim().length === 0) return { kind: "missing" };
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { kind: "malformed" };
  }
  if (url.username.length > 0 || url.password.length > 0) return { kind: "malformed" };
  if (url.protocol !== "https:" && url.protocol !== "http:") return { kind: "malformed" };
  return parsePlatformHost(url.hostname);
}

/**
 * Vercel documents `host` and `x-forwarded-host` as the same hostname: the
 * domain the client accessed, not the deployment URL.
 * https://vercel.com/docs/headers/request-headers
 * A forwarded value is therefore a consistency check, never a replacement.
 * `origin` is client-set and is checked only when the browser sent it.
 * Page GET requests often omit it; a contradictory value still fails closed.
 */
export function resolveProductionLiveHost(headerList: HeaderList): {
  trustedHost: string | null;
  reason: "ok" | ProductionLiveHostRefusal;
} {
  const host = parsePlatformHost(headerList.get("host"));
  const forwarded = parsePlatformHost(headerList.get("x-forwarded-host"));
  const origin = parseOriginHost(headerList.get("origin"));
  if (
    host.kind === "malformed" ||
    forwarded.kind === "malformed" ||
    origin.kind === "malformed"
  ) {
    return { trustedHost: null, reason: "HOST_AMBIGUOUS" };
  }
  if (host.kind !== "host") {
    return { trustedHost: null, reason: "HOST_UNTRUSTED" };
  }
  if (forwarded.kind === "host" && forwarded.value !== host.value) {
    return {
      trustedHost: null,
      reason: isAuthorizedProductionHost(forwarded.value)
        ? "HOST_UNTRUSTED"
        : "HOST_AMBIGUOUS",
    };
  }
  if (origin.kind === "host" && origin.value !== host.value) {
    return { trustedHost: null, reason: "HOST_AMBIGUOUS" };
  }
  if (!isAuthorizedProductionHost(host.value)) {
    return { trustedHost: null, reason: "HOST_MISMATCH" };
  }
  return { trustedHost: host.value, reason: "ok" };
}

/**
 * Trusted public host, or null when the header set is missing, malformed,
 * contradictory, or not an authorized production hostname.
 */
export function readTrustedRequestHost(headerList: HeaderList): string | null {
  return resolveProductionLiveHost(headerList).trustedHost;
}

function productionEnvironmentMatches(
  env: ProductionLiveAuthorizationEnv
): boolean {
  return (
    env.vercelEnv === "production" &&
    env.vercelProjectId === PRODUCTION_LIVE_PROJECT_ID &&
    productionHost(env.supabaseUrl) === PRODUCTION_SUPABASE_HOST
  );
}

/**
 * The member-import RPC client reads only this URL. A separate SUPABASE_URL
 * must not decide whether the production deployment checks apply.
 */
export function memberImportWriteDatabaseUrl(
  env: Record<string, string | undefined>
): string | undefined {
  return env.NEXT_PUBLIC_SUPABASE_URL;
}

/**
 * Ordinary imports against the production database are accepted only from the
 * production deployment on a-basa.com or www.a-basa.com. Any other database
 * host is a local or auxiliary target. This check has no time window and no
 * member allowlist. `env.supabaseUrl` must be the URL the write client will use.
 */
export function productionImportDeploymentAllowed(
  env: ProductionLiveAuthorizationEnv,
  hostOk: boolean
): boolean {
  if (productionHost(env.supabaseUrl) !== PRODUCTION_SUPABASE_HOST) return true;
  return (
    env.vercelEnv === "production" &&
    hostOk &&
    env.vercelProjectId === PRODUCTION_LIVE_PROJECT_ID
  );
}

function productionLiveExpiryState(
  env: ProductionLiveAuthorizationEnv,
  now: Date
): "passed" | "expired" | "disabled" {
  const expiresAt = parseExplicitUtcExpiration(env.expiresAt);
  const nowMs = now.getTime();
  if (expiresAt === null || !Number.isFinite(nowMs)) return "disabled";
  const remaining = expiresAt - nowMs;
  if (remaining <= 0) return "expired";
  if (remaining > PRODUCTION_LIVE_MAX_WINDOW_MS) return "disabled";
  return "passed";
}

/**
 * Shared decision for the import page and the live server action.
 * `now` is the server clock. Callers must not pass a browser timestamp.
 */
export function evaluateProductionLiveAuthorization(
  env: ProductionLiveAuthorizationEnv,
  now: Date,
  headerList: HeaderList
): ProductionLiveAuthorizationDecision {
  const host = resolveProductionLiveHost(headerList);
  const expiryPassed = productionLiveExpiryState(env, now) === "passed";
  const trustedHostPassed = host.reason === "ok";
  const environmentMatched =
    host.reason === "ok" && productionEnvironmentMatches(env);
  if (host.reason !== "ok") {
    return {
      active: false,
      reason: host.reason,
      trustedHostPassed,
      expiryPassed,
      environmentMatched: false,
    };
  }
  if (!environmentMatched) {
    return {
      active: false,
      reason: "AUTHORIZATION_DISABLED",
      trustedHostPassed,
      expiryPassed,
      environmentMatched: false,
    };
  }
  if (!expiryPassed) {
    return {
      active: false,
      reason:
        productionLiveExpiryState(env, now) === "expired"
          ? "AUTHORIZATION_EXPIRED"
          : "AUTHORIZATION_DISABLED",
      trustedHostPassed,
      expiryPassed,
      environmentMatched: true,
    };
  }
  return {
    active: true,
    reason: "authorized",
    trustedHostPassed: true,
    expiryPassed: true,
    environmentMatched: true,
  };
}

/**
 * `now` is the server clock. Callers must not pass a browser timestamp.
 * `requestHost` must already be the trusted host from `readTrustedRequestHost`.
 * A window longer than 30 minutes is rejected so authorization cannot be open-ended.
 */
export function isProductionLiveAuthorizationActive(
  env: ProductionLiveAuthorizationEnv,
  now: Date = new Date(),
  requestHost: string | null = null
): boolean {
  if (!isAuthorizedProductionHost(requestHost)) return false;
  return (
    productionEnvironmentMatches(env) &&
    productionLiveExpiryState(env, now) === "passed"
  );
}

export function isClosedDatabaseImportGate(result: {
  code?: string | null;
  message?: string | null;
}): boolean {
  if (
    result.code === "writes_disabled" &&
    /database member import writes are disabled/i.test(result.message ?? "")
  ) {
    return true;
  }
  if (
    result.code === "club_not_authorized" ||
    result.code === "database_emergency_stop" ||
    result.code === "club_authorization_expired" ||
    result.code === "legacy_gate_blocked"
  ) {
    return true;
  }
  return false;
}

export function productionLiveRefusalRecord(input: {
  now: Date;
  runId?: string | null;
  deploymentId?: string | null;
  reason: ProductionLiveAuthorizationReason;
  trustedHostPassed: boolean;
  expiryPassed: boolean;
  payloadApproved: boolean;
  rpcReached: boolean;
  mismatch?: string | null;
}): Record<string, string | boolean | null> {
  const reason = REFUSAL_REASONS.has(input.reason)
    ? input.reason
    : "OTHER_AUTHORIZATION_FAILURE";
  const deploymentId =
    typeof input.deploymentId === "string" && DEPLOYMENT_ID.test(input.deploymentId)
      ? input.deploymentId
      : null;
  const correlationId =
    typeof input.runId === "string" && isValidImportRunId(input.runId)
      ? input.runId
      : null;
  const mismatch = readProductionLivePayloadMismatch(input.mismatch);
  return {
    event: "members_import_live_authorization",
    timestamp: input.now.toISOString(),
    correlationId,
    deploymentId,
    decision: "refused",
    reason,
    trustedHostPassed: input.trustedHostPassed,
    expiryPassed: input.expiryPassed,
    payloadApproved: input.payloadApproved,
    rpcReached: input.rpcReached,
    ...(mismatch ? { mismatch } : {}),
  };
}

function blank(value: string | null | undefined): boolean {
  return value == null || value.trim() === "";
}

export function isApprovedProductionLivePayload(
  items: ReadonlyArray<{ payload: ImportMemberPersistPayload }>
): boolean {
  if (items.length !== APPROVED_PRODUCTION_LIVE_MEMBERS.length) return false;
  const actual = items
    .map((item) => item.payload)
    .slice()
    .sort((a, b) => (a.external_code ?? "").localeCompare(b.external_code ?? ""));
  return actual.every((payload, index) => {
    const approved = APPROVED_PRODUCTION_LIVE_MEMBERS[index];
    if (!approved) return false;
    return (
      payload.first_name === approved.first_name &&
      payload.last_name === approved.last_name &&
      payload.external_code === approved.external_code &&
      payload.active === true &&
      payload.email_disposition === "none" &&
      blank(payload.email) &&
      blank(payload.family_contact_email) &&
      blank(payload.phone) &&
      blank(payload.date_of_birth) &&
      blank(payload.oib) &&
      blank(payload.gender) &&
      blank(payload.address)
    );
  });
}

export type ProductionLivePayloadMismatch =
  | "ROW_COUNT"
  | "IDENTITY"
  | "ACTIVE"
  | "EMAIL_DISPOSITION"
  | "SECONDARY_FIELD";

const PAYLOAD_MISMATCHES = new Set<ProductionLivePayloadMismatch>([
  "ROW_COUNT",
  "IDENTITY",
  "ACTIVE",
  "EMAIL_DISPOSITION",
  "SECONDARY_FIELD",
]);

/**
 * Safe allowlist failure class. Field values, names, and codes stay out of logs.
 * Null means the payload is approved.
 */
export function explainProductionLivePayloadMismatch(
  items: ReadonlyArray<{ payload: ImportMemberPersistPayload }>
): ProductionLivePayloadMismatch | null {
  if (isApprovedProductionLivePayload(items)) return null;
  if (items.length !== APPROVED_PRODUCTION_LIVE_MEMBERS.length) return "ROW_COUNT";
  const actual = items
    .map((item) => item.payload)
    .slice()
    .sort((a, b) => (a.external_code ?? "").localeCompare(b.external_code ?? ""));
  for (let index = 0; index < actual.length; index += 1) {
    const payload = actual[index]!;
    const approved = APPROVED_PRODUCTION_LIVE_MEMBERS[index];
    if (
      !approved ||
      payload.first_name !== approved.first_name ||
      payload.last_name !== approved.last_name ||
      payload.external_code !== approved.external_code
    ) {
      return "IDENTITY";
    }
    if (payload.active !== true) return "ACTIVE";
    if (payload.email_disposition !== "none") return "EMAIL_DISPOSITION";
    if (
      !blank(payload.email) ||
      !blank(payload.family_contact_email) ||
      !blank(payload.phone) ||
      !blank(payload.date_of_birth) ||
      !blank(payload.oib) ||
      !blank(payload.gender) ||
      !blank(payload.address)
    ) {
      return "SECONDARY_FIELD";
    }
  }
  return "IDENTITY";
}

export function readProductionLivePayloadMismatch(
  value: string | null | undefined
): ProductionLivePayloadMismatch | null {
  if (!value || !PAYLOAD_MISMATCHES.has(value as ProductionLivePayloadMismatch)) {
    return null;
  }
  return value as ProductionLivePayloadMismatch;
}
