/**
 * Isolated JWT/GRANT smoke checks for club hardening.
 *
 * Uses PostgREST fetch only (no supabase-js Realtime / WebSocket).
 *
 * Env (disposable only):
 *   ISOLATED_SUPABASE_URL / SANDBOX_SUPABASE_URL
 *   ISOLATED_SUPABASE_ANON_KEY / SANDBOX_SUPABASE_ANON_KEY
 *   ISOLATED_TARGET_CLUB_ID (optional)
 *   CI=true → missing/unreachable env is FAIL (not NOT_RUN)
 *
 * Never prints secrets. Never uses service_role to simulate users.
 */

const IN_CI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
const PROD_HOST = "grvomwpejsgokxcandkr.supabase.co";

function fail(payload) {
  console.log(JSON.stringify({ status: "FAIL", ...payload }));
  process.exit(1);
}

function notRun(payload) {
  if (IN_CI) {
    fail({ ...payload, reason: payload.reason || "not_run_in_ci" });
  }
  console.log(JSON.stringify({ status: "NOT_RUN", ...payload }));
  process.exit(0);
}

function unquote(value) {
  if (typeof value !== "string") return value;
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

// Strip ambient production keys from process env for this process.
for (const key of Object.keys(process.env)) {
  const lower = key.toLowerCase();
  if (
    (lower.includes("supabase") || lower.includes("database_url")) &&
    !key.startsWith("ISOLATED_") &&
    !key.startsWith("SANDBOX_") &&
    key !== "CI" &&
    key !== "GITHUB_ACTIONS"
  ) {
    delete process.env[key];
  }
}

const url = unquote(
  process.env.ISOLATED_SUPABASE_URL || process.env.SANDBOX_SUPABASE_URL
);
const anon = unquote(
  process.env.ISOLATED_SUPABASE_ANON_KEY || process.env.SANDBOX_SUPABASE_ANON_KEY
);

if (!url || !anon) {
  notRun({ reason: "isolated_or_sandbox_url_or_anon_key_missing" });
}

if (url.includes(PROD_HOST)) {
  fail({ reason: "refused_production_host" });
}

if (!/127\.0\.0\.1|localhost/.test(url)) {
  fail({ reason: "refused_non_loopback_api_url" });
}

const probe = await fetch(`${url}/rest/v1/`, {
  headers: {
    apikey: anon,
    Authorization: `Bearer ${anon}`,
    Accept: "application/openapi+json",
  },
});

if (!probe.ok) {
  notRun({
    reason: "isolated_openapi_unreachable",
    httpStatus: probe.status,
  });
}

const targetClubId =
  process.env.ISOLATED_TARGET_CLUB_ID ||
  "22222222-2222-2222-2222-222222222201";

const results = {
  status: "FAIL",
  anonUpdateDenied: null,
  anonCreateClubDenied: null,
};

const restHeaders = {
  apikey: anon,
  Authorization: `Bearer ${anon}`,
  "Content-Type": "application/json",
  Prefer: "return=minimal",
};

{
  const response = await fetch(
    `${url}/rest/v1/club?id=eq.${encodeURIComponent(targetClubId)}`,
    {
      method: "PATCH",
      headers: restHeaders,
      body: JSON.stringify({ name: "isolated-hardening-probe" }),
    }
  );
  // After UPDATE revoke, PostgREST must reject the request (non-2xx).
  results.anonUpdateDenied = !response.ok;
  results.anonUpdateStatus = response.status;
}

{
  const response = await fetch(`${url}/rest/v1/rpc/create_club`, {
    method: "POST",
    headers: restHeaders,
    body: JSON.stringify({ club_name: "isolated-hardening-must-fail" }),
  });
  // After EXECUTE revoke, RPC must be rejected (non-2xx).
  results.anonCreateClubDenied = !response.ok;
  results.anonCreateClubStatus = response.status;
}

const pass =
  results.anonUpdateDenied === true && results.anonCreateClubDenied === true;

results.status = pass ? "PASS" : "FAIL";
console.log(JSON.stringify(results));
process.exit(pass ? 0 : 1);
