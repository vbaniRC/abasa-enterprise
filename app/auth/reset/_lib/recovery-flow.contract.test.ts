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

pass("login still requests recovery redirect to /auth/reset", () => {
  assert.match(login, /resetPasswordForEmail/);
  assert.match(login, /\/auth\/reset/);
});

pass("marker-only authorization is removed from gate", () => {
  assert.doesNotMatch(passwordLib, /recoveryMarkerPresent/);
  assert.match(passwordLib, /serverRecoveryAuthorized/);
  assert.doesNotMatch(passwordLib, /sessionStorage/);
});

pass("server sets httpOnly recovery cookie bound to user + session", () => {
  assert.match(recoveryServer, /httpOnly:\s*true/);
  assert.match(recoveryServer, /setRecoveryAuthCookie\(userId,\s*refreshToken\)/);
  assert.match(recoveryServer, /recoveryCookieMatchesSession/);
  assert.match(recoveryServer, /isRecoveryRedirectType\(redirectType\)/);
  assert.match(recoveryServer, /buildRecoveryAuthCookieValue/);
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

pass("failed exchange clears recovery cookie", () => {
  assert.match(
    recoveryServer,
    /if \(error\) \{[\s\S]*clearRecoveryAuthCookie\(\)/
  );
});

pass("non-recovery exchange on reset rejects leftover session", () => {
  assert.match(resetPage, /rejectNonRecoverySession/);
  assert.match(recoveryServer, /rejectNonRecoverySession/);
});

pass("reset page uses server consumeAuthCode once", () => {
  assert.match(resetPage, /consumeAuthCode/);
  assert.match(resetPage, /bootstrappedRef/);
  assert.match(resetPage, /updatePasswordWithRecovery/);
  assert.doesNotMatch(resetPage, /sessionStorage/);
  assert.doesNotMatch(resetPage, /createRecoveryBrowserClient/);
});

pass("callback exchanges via server and routes recovery to reset", () => {
  assert.match(callback, /consumeAuthCode/);
  assert.match(callback, /type === "recovery"/);
  assert.match(callback, /\/auth\/reset/);
  assert.doesNotMatch(callback, /sessionStorage/);
});

pass("middleware includes /auth/reset", () => {
  assert.match(middleware, /\/auth\/reset/);
});

pass("cancel clears recovery authorization", () => {
  assert.match(resetPage, /cancelPasswordRecovery/);
  assert.match(recoveryServer, /cancelPasswordRecovery/);
});

pass("logout API clears recovery cookie", () => {
  const logoutRoute = readFileSync(
    resolve("app/api/auth/logout/route.ts"),
    "utf8"
  );
  assert.match(logoutRoute, /RECOVERY_AUTH_COOKIE/);
  assert.match(logoutRoute, /maxAge:\s*0/);
});

console.log("Password recovery flow contract tests complete.");
