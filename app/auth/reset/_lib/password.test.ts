import assert from "node:assert/strict";

import {
  evaluateRecoveryGate,
  getPasswordRequirements,
  isPasswordStrongEnough,
  passwordsMatch,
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
  // Matches register rules: uppercase + number + special + length (lowercase optional).
  assert.equal(isPasswordStrongEnough("ALLUPPERCASE1!"), true);
});

pass("accepts strong passwords", () => {
  assert.equal(isPasswordStrongEnough("ValidPass1!"), true);
  const requirements = getPasswordRequirements("ValidPass1!");
  assert.equal(requirements.every((item) => item.valid), true);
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
    exchangeErrorMessage: null,
    redirectType: null,
    passwordRecoveryEventReceived: false,
    recoveryMarkerPresent: false,
  });
  assert.equal(result.status, "invalid");
  if (result.status === "invalid") {
    assert.match(result.message, /invalid or has expired/i);
  }
});

pass("normal session signals are not enough", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: false,
    exchangeErrorMessage: null,
    redirectType: null,
    passwordRecoveryEventReceived: false,
    recoveryMarkerPresent: false,
  });
  assert.equal(result.status, "invalid");
});

pass("recovery redirectType authorizes", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: true,
    exchangeErrorMessage: null,
    redirectType: "recovery",
    passwordRecoveryEventReceived: false,
    recoveryMarkerPresent: false,
  });
  assert.equal(result.status, "authorized");
});

pass("PASSWORD_RECOVERY event authorizes", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: false,
    exchangeErrorMessage: null,
    redirectType: null,
    passwordRecoveryEventReceived: true,
    recoveryMarkerPresent: false,
  });
  assert.equal(result.status, "authorized");
});

pass("recovery session marker authorizes after callback hop", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: false,
    exchangeErrorMessage: null,
    redirectType: null,
    passwordRecoveryEventReceived: false,
    recoveryMarkerPresent: true,
  });
  assert.equal(result.status, "authorized");
});

pass("exchange failure is invalid", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: true,
    exchangeErrorMessage: "Invalid code",
    redirectType: null,
    passwordRecoveryEventReceived: false,
    recoveryMarkerPresent: false,
  });
  assert.equal(result.status, "invalid");
  if (result.status === "invalid") {
    assert.equal(result.message, "Invalid code");
  }
});

pass("pending while code exchange is in flight without type yet", () => {
  const result = evaluateRecoveryGate({
    urlError: null,
    urlErrorDescription: null,
    hasRecoveryCode: true,
    exchangeErrorMessage: null,
    redirectType: null,
    passwordRecoveryEventReceived: false,
    recoveryMarkerPresent: false,
  });
  assert.equal(result.status, "pending");
});

console.log("Password recovery helper tests complete.");
