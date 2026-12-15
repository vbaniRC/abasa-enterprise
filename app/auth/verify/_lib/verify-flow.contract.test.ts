/**
 * Source-level contracts for branded signup verification.
 * Synthetic fixtures only — no Auth users, no emails.
 *
 * Run: npx tsx app/auth/verify/_lib/verify-flow.contract.test.ts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  mapAuthUrlError,
  mapVerifyOtpError,
  parseSignupVerifySearchParams,
  resolveSignupVerifySuccessPath,
  SIGNUP_VERIFY_SUCCESS_PATH,
  stripSensitiveAuthSearch,
} from "./verify-signup";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const page = readFileSync(resolve("app/auth/verify/page.tsx"), "utf8");
const bootstrap = readFileSync(
  resolve("app/auth/verify/_lib/verify-bootstrap.ts"),
  "utf8"
);
const helpers = readFileSync(
  resolve("app/auth/verify/_lib/verify-signup.ts"),
  "utf8"
);
const login = readFileSync(resolve("app/auth/login/page.tsx"), "utf8");
const callback = readFileSync(resolve("app/auth/callback/page.tsx"), "utf8");
const register = readFileSync(resolve("app/auth/register/page.tsx"), "utf8");
const resetPage = readFileSync(resolve("app/auth/reset/page.tsx"), "utf8");
const middleware = readFileSync(resolve("middleware.ts"), "utf8");

pass("signup confirmation: branded token_hash path uses verifyOtp", () => {
  assert.match(bootstrap, /verifyOtp\(\{\s*[\s\S]*token_hash/);
  assert.match(bootstrap, /type:\s*parsed\.type/);
});

pass("token_hash verification: accepts email type fixture", () => {
  const parsed = parseSignupVerifySearchParams(
    "token_hash=synth_token_hash_abc&type=email"
  );
  assert.equal(parsed.kind, "token_hash");
  if (parsed.kind === "token_hash") {
    assert.equal(parsed.type, "email");
    assert.equal(parsed.tokenHash, "synth_token_hash_abc");
  }
});

pass("token_hash verification: accepts deprecated signup type fixture", () => {
  const parsed = parseSignupVerifySearchParams(
    "token_hash=synth_token_hash_def&type=signup"
  );
  assert.equal(parsed.kind, "token_hash");
  if (parsed.kind === "token_hash") {
    assert.equal(parsed.type, "signup");
  }
});

pass("invalid token: missing type rejected", () => {
  const parsed = parseSignupVerifySearchParams("token_hash=synth_only");
  assert.equal(parsed.kind, "auth_error");
});

pass("invalid token: recovery type rejected on signup verify", () => {
  const parsed = parseSignupVerifySearchParams(
    "token_hash=synth&type=recovery"
  );
  assert.equal(parsed.kind, "auth_error");
});

pass("expired token: mapVerifyOtpError + mapAuthUrlError", () => {
  assert.match(mapVerifyOtpError("otp_expired"), /expired/i);
  assert.match(
    mapAuthUrlError("access_denied", "Email link is invalid or has expired"),
    /expired|invalid/i
  );
});

pass("token replay / reused: user-safe copy", () => {
  assert.match(
    mapVerifyOtpError("Token has already been used"),
    /already been used|signing in/i
  );
  assert.match(
    mapVerifyOtpError("Email already confirmed"),
    /already been used|signing in/i
  );
});

pass("already confirmed: only from verifyOtp response or bare waiting page", () => {
  assert.match(bootstrap, /email_confirmed_at/);
  assert.match(bootstrap, /alreadyConfirmedUser\(data\.user\)/);
  // Failed token_hash / pkce paths must not fall back to getUser success.
  const tokenFail = bootstrap.indexOf('if (error) {');
  const tokenFailBlock = bootstrap.slice(tokenFail, tokenFail + 350);
  assert.match(tokenFailBlock, /status:\s*"error"/);
  assert.doesNotMatch(tokenFailBlock, /getUser/);
  const pkceFail = bootstrap.indexOf("if (result.ok === false)");
  const pkceFailBlock = bootstrap.slice(pkceFail, pkceFail + 350);
  assert.match(pkceFailBlock, /status:\s*"error"/);
  assert.doesNotMatch(pkceFailBlock, /getUser/);
});

pass("missing parameters: waiting state with resend", () => {
  assert.deepEqual(parseSignupVerifySearchParams(""), { kind: "none" });
  assert.match(bootstrap, /status:\s*"waiting"/);
  assert.match(page, /Resend verification email/);
});

pass("existing confirmation links: legacy PKCE code still handled", () => {
  const parsed = parseSignupVerifySearchParams("code=synth_pkce_code");
  assert.deepEqual(parsed, { kind: "pkce_code", code: "synth_pkce_code" });
  assert.match(bootstrap, /consumeAuthCodeOnce/);
});

pass("legacy PKCE: strip URL before exchange; no browser client race", () => {
  const bootFnStart = bootstrap.indexOf(
    "export function bootstrapSignupVerify"
  );
  const bootFn = bootstrap.slice(bootFnStart);
  const clearIdx = bootFn.indexOf("clearSensitiveQueryParams()");
  const runIdx = bootFn.indexOf("runVerification(parsed)");
  assert.ok(clearIdx >= 0 && runIdx > clearIdx);

  const runStart = bootstrap.indexOf("async function runVerification");
  const pkceStart = bootstrap.indexOf(
    'if (parsed.kind === "pkce_code")',
    runStart
  );
  const pkceBlock = bootstrap.slice(pkceStart, pkceStart + 700);
  assert.match(pkceBlock, /consumeAuthCodeOnce/);
  assert.doesNotMatch(pkceBlock, /createClient\(/);

  assert.match(
    page,
    /Create the browser client only after bootstrap has cleared auth params/
  );
  const pageBodyStart = page.indexOf("export default function VerifyPage");
  const bootstrapCall = page.indexOf("bootstrapSignupVerify()");
  const firstCreateClient = page.indexOf("createClient()", pageBodyStart);
  assert.ok(bootstrapCall > pageBodyStart);
  assert.ok(
    firstCreateClient > bootstrapCall,
    "page must not createClient before bootstrapSignupVerify"
  );
});

pass("remount after URL strip joins in-flight / one-shot lastCompleted", () => {
  assert.match(bootstrap, /lastCompleted/);
  const bootFn = bootstrap.slice(
    bootstrap.indexOf("export function bootstrapSignupVerify")
  );
  const noneJoin = bootFn.indexOf('if (parsed.kind === "none")');
  const clearIdx = bootFn.indexOf("clearSensitiveQueryParams()");
  assert.ok(noneJoin >= 0 && noneJoin < clearIdx);
  const noneBlock = bootFn.slice(noneJoin, clearIdx);
  assert.match(noneBlock, /inFlight/);
  assert.match(noneBlock, /lastCompleted = null/);
  assert.match(bootFn, /parsed\.kind !== "none"/);
});

pass("login regression: password sign-in untouched", () => {
  assert.match(login, /signInWithPassword/);
  assert.match(login, /resetPasswordForEmail/);
});

pass("password recovery regression: reset + callback intact", () => {
  assert.match(resetPage, /bootstrapResetPasswordPage|updatePasswordWithRecovery/);
  assert.match(callback, /consumeAuthCodeOnce/);
  assert.match(callback, /\/auth\/reset/);
});

pass("OAuth callback regression: dashboard hop preserved", () => {
  assert.match(callback, /\/dashboard/);
  assert.doesNotMatch(callback, /verifyOtp/);
});

pass("redirect security: fixed path, strip open-redirect keys", () => {
  assert.equal(
    resolveSignupVerifySuccessPath(
      "token_hash=x&type=email&next=https://evil.example"
    ),
    SIGNUP_VERIFY_SUCCESS_PATH
  );
  assert.equal(SIGNUP_VERIFY_SUCCESS_PATH, "/dashboard");
  const cleaned = stripSensitiveAuthSearch(
    "/auth/verify",
    "token_hash=SECRET&type=email&next=https://evil.example&redirect_to=/admin"
  );
  assert.equal(cleaned, "/auth/verify");
  assert.doesNotMatch(cleaned, /SECRET|evil|admin/i);
  assert.doesNotMatch(page, /window\.location\s*=/);
  assert.doesNotMatch(bootstrap, /SERVICE_ROLE|service_role/);
});

pass("never log verification tokens", () => {
  for (const src of [page, bootstrap, helpers]) {
    assert.doesNotMatch(src, /console\.(log|debug|info|warn|error)/);
  }
});

pass("register still targets /auth/verify for confirmation", () => {
  assert.match(register, /emailRedirectTo:.*\/auth\/verify/);
});

pass("middleware still excludes /auth/verify from auth gate", () => {
  assert.match(middleware, /\/auth\/verify/);
});

console.log("\nAll verify-flow contract checks passed.");
