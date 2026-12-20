/**
 * Server-side production live-import authorization.
 * Missing, invalid, or expired configuration refuses the request.
 * The expiration is an absolute UTC timestamp read from server configuration.
 * After it passes, new requests stop without another deployment.
 * This does not close private.member_import_settings.
 */

import type { ImportMemberPersistPayload } from "./types";
import { parseExplicitUtcExpiration } from "./test-live-import";

export const PRODUCTION_LIVE_PROJECT_ID = "prj_VPuVrAsGtUJHM5b25eejXbtJAvDY";
export const PRODUCTION_SUPABASE_HOST = "grvomwpejsgokxcandkr.supabase.co";
export const CANONICAL_PRODUCTION_HOST = "a-basa.com";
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

/**
 * Host header as supplied by the platform through `headers()` from `next/headers`.
 * On Vercel that header is the domain the client used to reach this deployment.
 * Forwarded headers are ignored, so a client cannot substitute another host.
 * An empty, listed, or port-qualified value cannot be verified and returns null.
 */
export function readTrustedRequestHost(headerList: {
  get(name: string): string | null;
}): string | null {
  const raw = headerList.get("host");
  if (raw == null) return null;
  const host = raw.trim().toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  if (host.startsWith(".") || host.endsWith(".")) return null;
  return host;
}

/**
 * `now` is the server clock. Callers must not pass a browser timestamp.
 * `requestHost` must be the platform host from `readTrustedRequestHost`.
 * A window longer than 30 minutes is rejected so authorization cannot be open-ended.
 */
export function isProductionLiveAuthorizationActive(
  env: ProductionLiveAuthorizationEnv,
  now: Date = new Date(),
  requestHost: string | null = null
): boolean {
  if (requestHost !== CANONICAL_PRODUCTION_HOST) return false;
  if (env.vercelEnv !== "production") return false;
  if (env.vercelProjectId !== PRODUCTION_LIVE_PROJECT_ID) return false;
  if (productionHost(env.supabaseUrl) !== PRODUCTION_SUPABASE_HOST) return false;
  const expiresAt = parseExplicitUtcExpiration(env.expiresAt);
  if (expiresAt === null) return false;
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return false;
  const remaining = expiresAt - nowMs;
  return remaining > 0 && remaining <= PRODUCTION_LIVE_MAX_WINDOW_MS;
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
