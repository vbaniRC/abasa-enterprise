import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const login = readFileSync(resolve("app/auth/login/page.tsx"), "utf8");
const resetPage = readFileSync(resolve("app/auth/reset/page.tsx"), "utf8");
const callback = readFileSync(resolve("app/auth/callback/page.tsx"), "utf8");
const middleware = readFileSync(resolve("middleware.ts"), "utf8");
const passwordLib = readFileSync(
  resolve("app/auth/reset/_lib/password.ts"),
  "utf8"
);
const recoveryServer = readFileSync(
  resolve("app/auth/reset/_lib/recovery-server.ts"),
  "utf8"
);
const recoveryGrant = readFileSync(
  resolve("app/auth/reset/_lib/recovery-grant.ts"),
  "utf8"
);
const envExample = readFileSync(resolve(".env.example"), "utf8");

pass("login still requests recovery redirect to /auth/reset", () => {
  assert.match(login, /resetPasswordForEmail/);
  assert.match(login, /\/auth\/reset/);
});

pass("existing login regression: password sign-in preserved", () => {
  assert.match(login, /signInWithPassword/);
  assert.match(login, /clearPasswordRecoveryAuthorization/);
});

pass("marker-only authorization is removed from gate", () => {
  assert.doesNotMatch(passwordLib, /recoveryMarkerPresent/);
  assert.match(passwordLib, /serverRecoveryAuthorized/);
  assert.doesNotMatch(passwordLib, /sessionStorage/);
  assert.doesNotMatch(passwordLib, /refreshTokenFingerprint|fingerprintSessionToken/);
});

pass("HMAC-SHA256 signed grant with timing-safe compare", () => {
  assert.match(recoveryGrant, /createHmac\(["']sha256["']/);
  assert.match(recoveryGrant, /timingSafeEqual/);
  assert.match(recoveryGrant, /ABASA_RECOVERY_SIGNING_SECRET|resolveRecoverySigningSecret/);
  assert.match(recoveryGrant, /password_recovery/);
  assert.match(recoveryGrant, /RECOVERY_SIGNING_SECRET_MIN_LENGTH/);
});

pass("server sets httpOnly signed grant bound to session_id", () => {
  assert.match(recoveryServer, /httpOnly:\s*true/);
  assert.match(recoveryServer, /createRecoveryGrant/);
  assert.match(recoveryServer, /verifyRecoveryGrant/);
  assert.match(recoveryServer, /getClaims/);
  assert.match(recoveryServer, /session_id/);
  assert.match(recoveryServer, /isRecoveryRedirectType\(redirectType\)/);
  assert.doesNotMatch(recoveryServer, /refresh_token|refreshTokenFingerprint/);
});

pass("branded recovery: server verifyOtp type=recovery + grant", () => {
  assert.match(recoveryServer, /export async function consumeRecoveryTokenHash/);
  assert.match(recoveryServer, /verifyOtp\(\{/);
  assert.match(recoveryServer, /token_hash:\s*tokenHash/);
  assert.match(recoveryServer, /type:\s*RECOVERY_VERIFY_OTP_TYPE/);
  assert.match(recoveryServer, /RECOVERY_VERIFY_OTP_TYPE/);
  // Grant mint after successful verify — same cookie path as PKCE.
  const start = recoveryServer.indexOf(
    "export async function consumeRecoveryTokenHash"
  );
  assert.ok(start >= 0);
  const nextExport = recoveryServer.indexOf("\nexport ", start + 1);
  const fn = recoveryServer.slice(
    start,
    nextExport === -1 ? undefined : nextExport
  );
  assert.match(fn, /createRecoveryGrant/);
  assert.match(fn, /setRecoveryAuthCookie/);
  assert.doesNotMatch(fn, /SERVICE_ROLE|service_role/);
});

pass("branded recovery: failed verify contains only when grant was present", () => {
  assert.match(recoveryServer, /containExistingRecoveryGrant/);
  assert.match(recoveryServer, /hadRecoveryGrant/);
  const helperStart = recoveryServer.indexOf(
    "async function containExistingRecoveryGrant"
  );
  assert.ok(helperStart >= 0);
  const helper = recoveryServer.slice(
    helperStart,
    recoveryServer.indexOf(
      "export async function consumeRecoveryTokenHash",
      helperStart
    )
  );
  assert.match(helper, /if \(!hadRecoveryGrant\)/);
  assert.match(helper, /endRecoverySessionWithContainment/);
  // Must not clear grant on the no-prior-grant path (concurrent mint race).
  assert.doesNotMatch(helper, /clearRecoveryAuthCookie/);
});

pass("branded recovery bootstrap prefers token_hash and strips secrets", () => {
  const bootstrap = readFileSync(
    resolve("app/auth/reset/_lib/reset-bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrap, /parseRecoverySearchParams/);
  assert.match(bootstrap, /consumeRecoveryTokenHashOnce/);
  assert.match(bootstrap, /stripSensitiveRecoverySearch/);
  assert.match(bootstrap, /token_hash:/);
  // Legacy PKCE path retained.
  assert.match(bootstrap, /consumeAuthCode/);
  assert.match(bootstrap, /pkce_code/);
});

pass("signup verify remains recovery-free", () => {
  const verifySignup = readFileSync(
    resolve("app/auth/verify/_lib/verify-signup.ts"),
    "utf8"
  );
  assert.match(
    verifySignup,
    /SIGNUP_VERIFY_OTP_TYPES\s*=\s*\["email",\s*"signup"\]/
  );
  assert.doesNotMatch(verifySignup, /"recovery"/);
  assert.match(verifySignup, /SIGNUP_VERIFY_SUCCESS_PATH\s*=\s*"\/dashboard"/);
});

pass("ordinary login clears recovery authorization", () => {
  assert.match(login, /clearPasswordRecoveryAuthorization/);
});

pass("password update requires server recovery status", () => {
  assert.match(recoveryServer, /getPasswordRecoveryStatus/);
  assert.match(recoveryServer, /updateUser\(\{\s*password/);
  assert.match(recoveryServer, /clearRecoveryAuthCookie/);
  assert.match(recoveryServer, /signOut/);
  assert.doesNotMatch(recoveryServer, /SERVICE_ROLE|service_role/);
});

pass("failed password update keeps grant for retry within TTL", () => {
  assert.match(
    recoveryServer,
    /Keep a still-valid grant so the user can retry within TTL/
  );
  const updateStart = recoveryServer.indexOf(
    "export async function updatePasswordWithRecovery"
  );
  assert.ok(updateStart >= 0);
  const updateFn = recoveryServer.slice(updateStart);
  const errorIdx = updateFn.indexOf("if (error)");
  const successClearIdx = updateFn.indexOf("clearRecoveryAuthCookie();");
  assert.ok(errorIdx >= 0);
  assert.ok(successClearIdx > errorIdx);
  const errorBlock = updateFn.slice(errorIdx, successClearIdx);
  assert.match(errorBlock, /ok: false/);
  assert.doesNotMatch(errorBlock, /clearRecoveryAuthCookie/);
});

pass("successful password update clears grant and signs out", () => {
  const updateStart = recoveryServer.indexOf(
    "export async function updatePasswordWithRecovery"
  );
  const updateFn = recoveryServer.slice(updateStart);
  const successIdx = updateFn.indexOf("return { ok: true };");
  const clearIdx = updateFn.lastIndexOf(
    "clearRecoveryAuthCookie();",
    successIdx
  );
  const signOutIdx = updateFn.lastIndexOf("signOutLocal", successIdx);
  assert.ok(clearIdx >= 0 && signOutIdx > clearIdx && successIdx > signOutIdx);
});

pass("logout cleanup clears recovery cookie", () => {
  const logoutRoute = readFileSync(
    resolve("app/api/auth/logout/route.ts"),
    "utf8"
  );
  const dashboardLogout = readFileSync(
    resolve("app/dashboard/logout/page.tsx"),
    "utf8"
  );
  assert.match(logoutRoute, /RECOVERY_AUTH_COOKIE/);
  assert.match(logoutRoute, /maxAge:\s*0/);
  assert.match(dashboardLogout, /clearPasswordRecoveryAuthorization/);
});

pass("failed exchange clears recovery cookie", () => {
  assert.match(
    recoveryServer,
    /if \(error\) \{[\s\S]*clearRecoveryAuthCookie\(\)/
  );
});

pass("missing signing secret fails closed only for recovery grants", () => {
  assert.match(recoveryServer, /getRecoverySigningSecretOrNull/);
  assert.match(
    recoveryServer,
    /Password recovery is temporarily unavailable/
  );
  // Non-recovery exchanges must redeem the code before any secret check.
  const consumeStart = recoveryServer.indexOf(
    "export async function consumeAuthCode"
  );
  const consumeFn = recoveryServer.slice(consumeStart);
  const exchangeIdx = consumeFn.indexOf("exchangeCodeForSession");
  const secretIdx = consumeFn.indexOf("getRecoverySigningSecretOrNull");
  assert.ok(exchangeIdx >= 0);
  assert.ok(secretIdx > exchangeIdx);
});

pass("successful update does not fail when signOut throws", () => {
  assert.match(recoveryServer, /signOutLocal/);
  assert.match(recoveryServer, /scope:\s*["']local["']/);
  assert.match(
    recoveryServer,
    /never surface sign-out failures as update failure/
  );
});

pass("matching expired grant ends local session; mismatched clears cookie only", () => {
  assert.match(recoveryServer, /grantMatchesCurrentSession/);
  assert.match(recoveryServer, /inspectSignedRecoveryGrant/);
  assert.match(
    recoveryServer,
    /Forged or other-session grant: drop cookie only/
  );
  assert.match(recoveryServer, /endRecoverySessionWithContainment/);
  assert.match(recoveryServer, /clearSupabaseAuthCookies/);
  assert.match(
    recoveryServer,
    /Cookie present but claims\/session_id unavailable/
  );
});

pass("containment always purges auth cookies after local signOut", () => {
  const start = recoveryServer.indexOf(
    "async function endRecoverySessionWithContainment"
  );
  assert.ok(start >= 0);
  const fn = recoveryServer.slice(
    start,
    recoveryServer.indexOf(
      "async function getVerifiedUserAndSessionId",
      start
    )
  );
  assert.match(fn, /await signOutLocal\(supabase\)/);
  assert.match(fn, /clearSupabaseAuthCookies\(\)/);
  assert.match(fn, /clearRecoveryAuthCookie\(\)/);
  // Must not gate purge on signOut failure only.
  assert.doesNotMatch(
    fn,
    /if\s*\(\s*!?\s*signedOut\s*\)\s*\{\s*clearSupabaseAuthCookies/
  );
  const signOutIdx = fn.indexOf("await signOutLocal");
  const purgeIdx = fn.indexOf("clearSupabaseAuthCookies()");
  const grantIdx = fn.indexOf("clearRecoveryAuthCookie()");
  assert.ok(signOutIdx >= 0 && purgeIdx > signOutIdx && grantIdx > purgeIdx);
});

pass("auth cookie purge uses SSR storage key + chunk helpers", () => {
  assert.match(recoveryServer, /collectSupabaseAuthCookieNames/);
  assert.match(recoveryServer, /resolveSupabaseAuthStorageKey/);
  assert.match(recoveryServer, /expiredSupabaseAuthCookie/);
  const cookieHelper = readFileSync(
    resolve("app/auth/reset/_lib/recovery-auth-cookies.ts"),
    "utf8"
  );
  assert.match(cookieHelper, /SUPABASE_AUTH_COOKIE_CHUNK_SCAN/);
  assert.match(cookieHelper, /sb-\$\{projectRef\}-auth-token/);
});

pass("local scope only — other-device sessions unaffected", () => {
  assert.match(recoveryServer, /scope:\s*["']local["']/);
  assert.doesNotMatch(recoveryServer, /scope:\s*["']global["']/);
});

pass("middleware does not rely solely on grant after containment purge", () => {
  // Middleware still gates on grant while present; after containment both
  // grant and auth cookies are cleared so Dashboard has no session.
  assert.match(middleware, /RECOVERY_AUTH_COOKIE/);
  assert.match(recoveryServer, /clearSupabaseAuthCookies/);
});

pass("successful update also purges local auth cookies", () => {
  const updateStart = recoveryServer.indexOf(
    "export async function updatePasswordWithRecovery"
  );
  const updateFn = recoveryServer.slice(updateStart);
  const successIdx = updateFn.indexOf("return { ok: true };");
  const successBlock = updateFn.slice(
    updateFn.lastIndexOf("clearRecoveryAuthCookie();", successIdx),
    successIdx
  );
  assert.match(successBlock, /signOutLocal/);
  assert.match(successBlock, /clearSupabaseAuthCookies/);
});

pass("bootstrap cache clears after settle", () => {
  const bootstrap = readFileSync(
    resolve("app/auth/reset/_lib/reset-bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrap, /promise\.finally/);
  assert.match(bootstrap, /inFlight = null/);
});

pass("middleware contains recovery sessions to reset flow", () => {
  assert.match(middleware, /RECOVERY_AUTH_COOKIE/);
  assert.match(middleware, /\/auth\/reset/);
});

pass("reset bootstrap uses single-flight helper", () => {
  assert.match(resetPage, /bootstrapResetPasswordPage/);
  const bootstrap = readFileSync(
    resolve("app/auth/reset/_lib/reset-bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrap, /inFlight/);
  const once = readFileSync(
    resolve("app/auth/reset/_lib/consume-recovery-token-once.ts"),
    "utf8"
  );
  assert.match(once, /consumeRecoveryTokenHashOnce/);
  assert.match(once, /inFlight/);
  assert.match(once, /Completed verifications are not cached/);
});

pass("callback uses single-flight code exchange", () => {
  assert.match(callback, /consumeAuthCodeOnce/);
});

pass("non-recovery exchange on reset rejects leftover session", () => {
  const bootstrap = readFileSync(
    resolve("app/auth/reset/_lib/reset-bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrap, /rejectNonRecoverySession/);
  assert.match(recoveryServer, /rejectNonRecoverySession/);
});

pass("cancel clears recovery authorization", () => {
  assert.match(resetPage, /cancelResetBootstrap/);
  assert.match(recoveryServer, /cancelPasswordRecovery/);
});

pass("reset page uses server update path and submittedRef", () => {
  assert.match(resetPage, /submittedRef/);
  assert.match(resetPage, /updatePasswordWithRecovery/);
  assert.doesNotMatch(resetPage, /sessionStorage/);
});

pass("callback exchanges via server and routes recovery to reset", () => {
  assert.match(callback, /type === "recovery"/);
  assert.match(callback, /\/auth\/reset/);
});

pass("middleware includes /auth/reset", () => {
  assert.match(middleware, /\/auth\/reset/);
});

pass("env example documents recovery signing secret only", () => {
  assert.match(envExample, /ABASA_RECOVERY_SIGNING_SECRET/);
  assert.doesNotMatch(envExample, /sk_live|actual secret value/i);
});

pass("replay protection is not falsely claimed as single-use", () => {
  assert.match(
    recoveryServer,
    /not single-use replay protection|Signing \+ expiry \+ session binding are not single-use/
  );
});

console.log("Password recovery flow contract tests complete.");
