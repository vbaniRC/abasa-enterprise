/**
 * Focused tests for branded signup verification helpers.
 * Run: npx tsx --test app/auth/verify/_lib/verify-signup.test.ts
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  DISALLOWED_REDIRECT_QUERY_KEYS,
  mapAuthUrlError,
  mapVerifyOtpError,
  parseSignupVerifySearchParams,
  resolveSignupVerifySuccessPath,
  SIGNUP_VERIFY_SUCCESS_PATH,
  stripSensitiveAuthSearch,
} from "./verify-signup";

describe("parseSignupVerifySearchParams", () => {
  it("parses branded token_hash + email type", () => {
    const parsed = parseSignupVerifySearchParams(
      "token_hash=abc123HASH&type=email"
    );
    assert.deepEqual(parsed, {
      kind: "token_hash",
      tokenHash: "abc123HASH",
      type: "email",
    });
  });

  it("accepts deprecated signup type for compatibility", () => {
    const parsed = parseSignupVerifySearchParams(
      "?token_hash=xyz&type=signup"
    );
    assert.equal(parsed.kind, "token_hash");
    if (parsed.kind === "token_hash") {
      assert.equal(parsed.type, "signup");
    }
  });

  it("rejects token_hash without allowed type", () => {
    const parsed = parseSignupVerifySearchParams(
      "token_hash=abc&type=recovery"
    );
    assert.equal(parsed.kind, "auth_error");
  });

  it("rejects token_hash with missing type", () => {
    const parsed = parseSignupVerifySearchParams("token_hash=abc");
    assert.equal(parsed.kind, "auth_error");
  });

  it("parses legacy PKCE code links", () => {
    const parsed = parseSignupVerifySearchParams("code=pkce-code-value");
    assert.deepEqual(parsed, { kind: "pkce_code", code: "pkce-code-value" });
  });

  it("prefers token_hash over code when both present", () => {
    const parsed = parseSignupVerifySearchParams(
      "token_hash=th&type=email&code=should-ignore"
    );
    assert.equal(parsed.kind, "token_hash");
  });

  it("maps auth error query params without echoing secrets", () => {
    const parsed = parseSignupVerifySearchParams(
      "error=access_denied&error_description=Link+is+invalid+or+has+expired"
    );
    assert.equal(parsed.kind, "auth_error");
    if (parsed.kind === "auth_error") {
      assert.match(parsed.message, /invalid|expired/i);
      assert.doesNotMatch(parsed.message, /token_hash|pkce-code/i);
    }
  });

  it("returns none when no verification params", () => {
    assert.deepEqual(parseSignupVerifySearchParams(""), { kind: "none" });
  });

  it("ignores open-redirect shaped params for success routing", () => {
    const success = resolveSignupVerifySuccessPath(
      "token_hash=x&type=email&next=https://evil.example"
    );
    assert.equal(success, SIGNUP_VERIFY_SUCCESS_PATH);
    assert.equal(success, "/dashboard");
    for (const key of DISALLOWED_REDIRECT_QUERY_KEYS) {
      assert.equal(key.includes("://"), false);
    }
  });
});

describe("stripSensitiveAuthSearch", () => {
  it("removes token_hash, code, type, and redirect params", () => {
    const next = stripSensitiveAuthSearch(
      "/auth/verify",
      "token_hash=SECRET&type=email&code=CODE&next=https://evil.example&utm=keep"
    );
    assert.equal(next, "/auth/verify?utm=keep");
    assert.doesNotMatch(next, /SECRET|CODE|email|evil/i);
  });

  it("returns bare pathname when only sensitive keys present", () => {
    assert.equal(
      stripSensitiveAuthSearch("/auth/verify", "token_hash=SECRET&type=email"),
      "/auth/verify"
    );
  });
});

describe("error mapping", () => {
  it("maps expired verifyOtp errors", () => {
    assert.match(mapVerifyOtpError("otp_expired"), /expired/i);
  });

  it("maps reused / already used errors", () => {
    assert.match(
      mapVerifyOtpError("Token has already been used"),
      /already been used|signing in/i
    );
  });

  it("never returns the raw token from mapAuthUrlError", () => {
    const msg = mapAuthUrlError("access_denied", "bad token_hash=SECRETVALUE");
    assert.doesNotMatch(msg, /SECRETVALUE/);
  });
});

describe("verify page + bootstrap wiring contracts", () => {
  const page = readFileSync(resolve("app/auth/verify/page.tsx"), "utf8");
  const bootstrap = readFileSync(
    resolve("app/auth/verify/_lib/verify-bootstrap.ts"),
    "utf8"
  );
  const helpers = readFileSync(
    resolve("app/auth/verify/_lib/verify-signup.ts"),
    "utf8"
  );

  it("calls verifyOtp with token_hash", () => {
    assert.match(bootstrap, /verifyOtp/);
    assert.match(bootstrap, /token_hash:\s*parsed\.tokenHash/);
    assert.match(page, /bootstrapSignupVerify/);
  });

  it("handles legacy PKCE code via consumeAuthCodeOnce", () => {
    assert.match(bootstrap, /consumeAuthCodeOnce/);
    assert.match(bootstrap, /pkce_code/);
    const runStart = bootstrap.indexOf("async function runVerification");
    const pkceStart = bootstrap.indexOf(
      'if (parsed.kind === "pkce_code")',
      runStart
    );
    const pkceBlock = bootstrap.slice(pkceStart, pkceStart + 700);
    assert.doesNotMatch(pkceBlock, /createClient\(/);
  });

  it("strips sensitive params before browser clients observe them", () => {
    assert.match(bootstrap, /stripSensitiveAuthSearch/);
    assert.match(bootstrap, /history\.replaceState/);
    const bootFn = bootstrap.slice(
      bootstrap.indexOf("export function bootstrapSignupVerify")
    );
    assert.ok(
      bootFn.indexOf("clearSensitiveQueryParams()") <
        bootFn.indexOf("runVerification(parsed)")
    );
  });

  it("does not log sensitive query values", () => {
    for (const src of [page, bootstrap, helpers]) {
      assert.doesNotMatch(
        src,
        /console\.(log|info|debug|warn|error)\([^)]*token/i
      );
      assert.doesNotMatch(
        src,
        /console\.(log|info|debug|warn|error)\([^)]*params/i
      );
    }
  });

  it("uses fixed success path helper (no open redirect)", () => {
    assert.match(page, /resolveSignupVerifySuccessPath/);
    assert.doesNotMatch(page, /router\.(push|replace)\(\s*params\.get\(/);
    assert.doesNotMatch(bootstrap, /params\.get\(["']next["']\)/);
    assert.match(helpers, /SIGNUP_VERIFY_SUCCESS_PATH\s*=\s*["']\/dashboard["']/);
  });

  it("preserves resend signup email", () => {
    assert.match(page, /auth\.resend/);
    assert.match(page, /type:\s*"signup"/);
    assert.match(page, /emailRedirectTo/);
  });

  it("does not use service role", () => {
    for (const src of [page, bootstrap, helpers]) {
      assert.doesNotMatch(
        src,
        /SERVICE_ROLE|createSupabaseAdminClient|service_role/
      );
    }
  });

  it("single-flights verification to avoid token replay on remount", () => {
    assert.match(bootstrap, /inFlight/);
    assert.match(bootstrap, /lastCompleted/);
    assert.match(bootstrap, /promise\.finally/);
    const bootFn = bootstrap.slice(
      bootstrap.indexOf("export function bootstrapSignupVerify")
    );
    assert.ok(
      bootFn.indexOf('if (parsed.kind === "none")') <
        bootFn.indexOf("clearSensitiveQueryParams()")
    );
  });

  it("accepts email and signup OTP types only", () => {
    assert.match(helpers, /\["email",\s*"signup"\]/);
    assert.doesNotMatch(
      helpers,
      /SIGNUP_VERIFY_OTP_TYPES\s*=\s*\[[^\]]*recovery/
    );
  });
});

describe("regression: recovery / oauth / login modules untouched by helpers", () => {
  it("keeps recovery redirect type helper available", async () => {
    const { isRecoveryRedirectType } = await import(
      "../../reset/_lib/password"
    );
    assert.equal(isRecoveryRedirectType("recovery"), true);
    assert.equal(isRecoveryRedirectType("signup"), false);
  });

  it("callback page still exchanges PKCE codes", () => {
    const callback = readFileSync(
      resolve("app/auth/callback/page.tsx"),
      "utf8"
    );
    assert.match(callback, /consumeAuthCodeOnce/);
    assert.match(callback, /\/auth\/reset/);
    assert.match(callback, /\/dashboard/);
  });

  it("login page still offers recovery redirectTo", () => {
    const login = readFileSync(resolve("app/auth/login/page.tsx"), "utf8");
    assert.match(login, /resetPasswordForEmail|redirectTo/);
    assert.match(login, /\/auth\/reset/);
  });
});
