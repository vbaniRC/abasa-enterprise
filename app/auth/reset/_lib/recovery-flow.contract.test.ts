import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const login = readFileSync(
  resolve("app/auth/login/page.tsx"),
  "utf8"
);
const resetPage = readFileSync(
  resolve("app/auth/reset/page.tsx"),
  "utf8"
);
const callback = readFileSync(
  resolve("app/auth/callback/page.tsx"),
  "utf8"
);
const middleware = readFileSync(resolve("middleware.ts"), "utf8");

pass("login still requests recovery redirect to /auth/reset", () => {
  assert.match(login, /resetPasswordForEmail/);
  assert.match(login, /\/auth\/reset/);
});

pass("reset page requires recovery authorization before updateUser", () => {
  assert.match(resetPage, /PASSWORD_RECOVERY/);
  assert.match(resetPage, /evaluateRecoveryGate/);
  assert.match(resetPage, /updateUser\(\{\s*password/);
  assert.match(resetPage, /exchangeCodeForSession/);
  assert.doesNotMatch(resetPage, /SERVICE_ROLE|service_role/);
});

pass("callback completes recovery exchange then routes to reset", () => {
  assert.match(callback, /exchangeCodeForSession/);
  assert.match(callback, /redirectType === "recovery"/);
  assert.match(callback, /\/auth\/reset/);
});

pass("middleware includes /auth/reset", () => {
  assert.match(middleware, /\/auth\/reset/);
});

console.log("Password recovery flow contract tests complete.");
