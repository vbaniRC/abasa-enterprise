import assert from "node:assert/strict";

import {
  buildRecoveryAuthCookieValue,
  evaluateRecoveryGate,
  getPasswordRequirements,
  isPasswordStrongEnough,
  isRecoveryRedirectType,
  passwordsMatch,
  recoveryCookieMatchesSession,
  recoveryCookieMatchesUser,
} from "./password";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("rejects weak passwords", () => {
  assert.equal(isPasswordStrongEnough("short"), false);
  assert.equal(isPasswordStrongEnough("alllowercase1!"), false);
  assert.equal(isPasswordStrongEnough("NoNumber!"), false);
  assert.equal(isPasswordStrongEnough("NoSpecial1"), false);
  assert.equal(isPasswordStrongEnough("ALLUPPERCASE1!"), true);
});

pass("accepts strong passwords", () => {
  assert.equal(isPasswordStrongEnough("ValidPass1!"), true);
  assert.equal(
    getPasswordRequirements("ValidPass1!").every((item) => item.valid),
    true
  );
});

pass("password confirmation must match", () => {
  assert.equal(passwordsMatch("ValidPass1!", "ValidPass1!"), true);
  assert.equal(passwordsMatch("ValidPass1!", "ValidPass2!"), false);
  assert.equal(passwordsMatch("", ""), false);
});

pass("url errors invalidate recovery", () => {
  const result = evaluateRecoveryGate({
    urlError: "access_denied",
    urlErrorDescription: "Email+link+is+invalid+or+has+expired",
    hasRecoveryCode: false,
    serverRecoveryAuthorized: false,
    exchangeErrorMessage: null,
  });
  assert.equal(result.status, "invalid");
});

pass("ordinary session / empty proof is rejected", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: false,
    serverRecoveryAuthorized: false,
    exchangeErrorMessage: null,
  });
  assert.equal(result.status, "invalid");
});

pass("forged client marker concept is not an authorization input", () => {
  // evaluateRecoveryGate has no recoveryMarkerPresent field; server flag required.
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: false,
    serverRecoveryAuthorized: false,
    exchangeErrorMessage: null,
  });
  assert.equal(result.status, "invalid");
});

pass("server recovery authorization accepts", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: false,
    serverRecoveryAuthorized: true,
    exchangeErrorMessage: null,
  });
  assert.equal(result.status, "authorized");
});

pass("exchange failure is invalid", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: true,
    serverRecoveryAuthorized: false,
    exchangeErrorMessage: "Invalid code",
  });
  assert.equal(result.status, "invalid");
  if (result.status === "invalid") {
    assert.equal(result.message, "Invalid code");
  }
});

pass("pending while code is present before server result", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: true,
    serverRecoveryAuthorized: false,
    exchangeErrorMessage: null,
  });
  assert.equal(result.status, "pending");
});

pass("recovery redirect type detection", () => {
  assert.equal(isRecoveryRedirectType("recovery"), true);
  assert.equal(isRecoveryRedirectType("signup"), false);
  assert.equal(isRecoveryRedirectType(null), false);
});

pass("recovery cookie must match user id (cross-user isolation)", () => {
  const cookieA = buildRecoveryAuthCookieValue(
    "user-a",
    "refresh-token-aaaaaaaaaaaaaaaa"
  );
  assert.equal(recoveryCookieMatchesUser(cookieA, "user-a"), true);
  assert.equal(recoveryCookieMatchesUser(cookieA, "user-b"), false);
  assert.equal(recoveryCookieMatchesUser(null, "user-a"), false);
  assert.equal(recoveryCookieMatchesUser("user-a", null), false);
  assert.equal(recoveryCookieMatchesUser("", "user-a"), false);
});

pass("ordinary session cannot reuse recovery cookie (session binding)", () => {
  const recoveryRefresh = "refresh-token-recovery-session-aaaa";
  const ordinaryRefresh = "refresh-token-ordinary-login-bbbb";
  const cookie = buildRecoveryAuthCookieValue("user-a", recoveryRefresh);
  assert.equal(
    recoveryCookieMatchesSession(cookie, "user-a", recoveryRefresh),
    true
  );
  assert.equal(
    recoveryCookieMatchesSession(cookie, "user-a", ordinaryRefresh),
    false
  );
  assert.equal(
    recoveryCookieMatchesSession(cookie, "user-b", recoveryRefresh),
    false
  );
});

pass("forged recovery marker string is not session proof", () => {
  assert.equal(
    recoveryCookieMatchesSession("forged-marker", "user-a", "refresh-token"),
    false
  );
});

pass("failed password validation helpers for update path", () => {
  assert.equal(passwordsMatch("ValidPass1!", "OtherPass1!"), false);
  assert.equal(isPasswordStrongEnough("weak"), false);
});

pass("successful password validation helpers for update path", () => {
  assert.equal(passwordsMatch("ValidPass1!", "ValidPass1!"), true);
  assert.equal(isPasswordStrongEnough("ValidPass1!"), true);
});

console.log("Password recovery helper tests complete.");
