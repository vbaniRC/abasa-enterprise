/**
 * Focused tests for branded password recovery helpers.
 * Run: npx --yes tsx --test app/auth/reset/_lib/recovery-token.test.ts
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  RECOVERY_DISALLOWED_REDIRECT_QUERY_KEYS,
  RECOVERY_VERIFY_OTP_TYPE,
  mapRecoveryAuthUrlError,
  mapRecoveryVerifyOtpError,
  parseRecoverySearchParams,
  stripSensitiveRecoverySearch,
} from "./recovery-token";

describe("parseRecoverySearchParams", () => {
  it("parses valid branded recovery token_hash + type=recovery", () => {
    const parsed = parseRecoverySearchParams(
      "token_hash=synth_recovery_hash_abc&type=recovery"
    );
    assert.deepEqual(parsed, {
      kind: "token_hash",
      tokenHash: "synth_recovery_hash_abc",
      type: "recovery",
    });
  });

  it("rejects missing token_hash when only type is present", () => {
    const parsed = parseRecoverySearchParams("type=recovery");
    assert.equal(parsed.kind, "none");
  });

  it("rejects wrong verification type (email)", () => {
    const parsed = parseRecoverySearchParams(
      "token_hash=synth&type=email"
    );
    assert.equal(parsed.kind, "auth_error");
  });

  it("rejects wrong verification type (signup)", () => {
    const parsed = parseRecoverySearchParams(
      "token_hash=synth&type=signup"
    );
    assert.equal(parsed.kind, "auth_error");
  });

  it("rejects token_hash with missing type", () => {
    const parsed = parseRecoverySearchParams("token_hash=synth_only");
    assert.equal(parsed.kind, "auth_error");
  });

  it("parses legacy PKCE recovery code", () => {
    const parsed = parseRecoverySearchParams("code=synth_pkce_code");
    assert.deepEqual(parsed, { kind: "pkce_code", code: "synth_pkce_code" });
  });

  it("prefers token_hash over code when both present", () => {
    const parsed = parseRecoverySearchParams(
      "token_hash=th&type=recovery&code=should-ignore"
    );
    assert.equal(parsed.kind, "token_hash");
    if (parsed.kind === "token_hash") {
      assert.equal(parsed.tokenHash, "th");
    }
  });

  it("ignores open-redirect params on branded links", () => {
    const parsed = parseRecoverySearchParams(
      "token_hash=x&type=recovery&next=https://evil.example&redirect_to=/admin"
    );
    assert.equal(parsed.kind, "token_hash");
  });

  it("maps URL auth errors without echoing tokens", () => {
    const parsed = parseRecoverySearchParams(
      "error=access_denied&error_description=bad+token_hash%3DSECRETVALUE"
    );
    assert.equal(parsed.kind, "auth_error");
    if (parsed.kind === "auth_error") {
      assert.doesNotMatch(parsed.message, /SECRETVALUE|token_hash=/i);
    }
  });
});

describe("mapRecoveryVerifyOtpError", () => {
  it("maps expired tokens", () => {
    assert.match(mapRecoveryVerifyOtpError("otp_expired"), /expired/i);
  });

  it("maps reused / already consumed tokens", () => {
    assert.match(
      mapRecoveryVerifyOtpError("Token has already been used"),
      /already been used/i
    );
  });

  it("maps invalid tokens", () => {
    assert.match(
      mapRecoveryVerifyOtpError("Invalid token"),
      /invalid|already been used/i
    );
  });

  it("never echoes raw token material", () => {
    const msg = mapRecoveryVerifyOtpError(
      "bad token_hash=SUPERSECRETHASH otp=123456"
    );
    assert.doesNotMatch(msg, /SUPERSECRETHASH|123456|token_hash=/i);
  });
});

describe("mapRecoveryAuthUrlError", () => {
  it("maps expired URL errors", () => {
    assert.match(
      mapRecoveryAuthUrlError("access_denied", "Email link is invalid or has expired"),
      /expired|invalid/i
    );
  });
});

describe("stripSensitiveRecoverySearch", () => {
  it("removes token_hash, type, code, and redirect params", () => {
    const next = stripSensitiveRecoverySearch(
      "/auth/reset",
      "token_hash=SECRET&type=recovery&code=CODE&next=https://evil.example&utm=keep"
    );
    assert.equal(next, "/auth/reset?utm=keep");
  });

  it("returns bare pathname when only sensitive keys remain", () => {
    assert.equal(
      stripSensitiveRecoverySearch(
        "/auth/reset",
        "token_hash=SECRET&type=recovery"
      ),
      "/auth/reset"
    );
  });

  it("lists open-redirect defence keys", () => {
    assert.ok(RECOVERY_DISALLOWED_REDIRECT_QUERY_KEYS.includes("next"));
    assert.ok(RECOVERY_DISALLOWED_REDIRECT_QUERY_KEYS.includes("redirect_to"));
  });
});

describe("recovery constants", () => {
  it("hard-codes recovery OTP type", () => {
    assert.equal(RECOVERY_VERIFY_OTP_TYPE, "recovery");
  });
});

describe("source safeguards (no token logging / signup isolation)", () => {
  const recoveryServer = readFileSync(
    resolve("app/auth/reset/_lib/recovery-server.ts"),
    "utf8"
  );
  const bootstrap = readFileSync(
    resolve("app/auth/reset/_lib/reset-bootstrap.ts"),
    "utf8"
  );
  const verifySignup = readFileSync(
    resolve("app/auth/verify/_lib/verify-signup.ts"),
    "utf8"
  );
  const login = readFileSync(resolve("app/auth/login/page.tsx"), "utf8");
  const callback = readFileSync(resolve("app/auth/callback/page.tsx"), "utf8");

  it("server verifyOtp uses hard-coded recovery type", () => {
    assert.match(recoveryServer, /consumeRecoveryTokenHash/);
    assert.match(recoveryServer, /verifyOtp\(\{/);
    assert.match(recoveryServer, /type:\s*RECOVERY_VERIFY_OTP_TYPE/);
    assert.doesNotMatch(recoveryServer, /SERVICE_ROLE|service_role/);
  });

  it("failed branded verify contains only prior recovery grants", () => {
    assert.match(recoveryServer, /containExistingRecoveryGrant/);
    assert.match(
      recoveryServer,
      /hadRecoveryGrant[\s\S]*containExistingRecoveryGrant/
    );
    const helperStart = recoveryServer.indexOf(
      "async function containExistingRecoveryGrant"
    );
    const helper = recoveryServer.slice(
      helperStart,
      recoveryServer.indexOf(
        "export async function consumeRecoveryTokenHash",
        helperStart
      )
    );
    assert.doesNotMatch(helper, /clearRecoveryAuthCookie/);
  });

  it("does not log token_hash", () => {
    assert.doesNotMatch(recoveryServer, /console\.(log|info|debug|warn|error)\([^\)]*token/i);
    assert.doesNotMatch(bootstrap, /console\.(log|info|debug|warn|error)\([^\)]*token/i);
  });

  it("signup verify still rejects recovery type", () => {
    assert.match(verifySignup, /SIGNUP_VERIFY_OTP_TYPES\s*=\s*\["email",\s*"signup"\]/);
    assert.doesNotMatch(verifySignup, /"recovery"/);
  });

  it("login still offers resetPasswordForEmail to /auth/reset", () => {
    assert.match(login, /resetPasswordForEmail/);
    assert.match(login, /\/auth\/reset/);
    assert.match(login, /signInWithPassword/);
  });

  it("OAuth callback still uses consumeAuthCodeOnce", () => {
    assert.match(callback, /consumeAuthCodeOnce/);
    assert.match(callback, /type === "recovery"/);
  });

  it("bootstrap strips sensitive params and uses single-flight token verify", () => {
    assert.match(bootstrap, /stripSensitiveRecoverySearch/);
    assert.match(bootstrap, /consumeRecoveryTokenHashOnce/);
    assert.match(bootstrap, /inFlight/);
  });

  it("successful recovery grant mint still required before password update", () => {
    assert.match(recoveryServer, /createRecoveryGrant/);
    assert.match(recoveryServer, /setRecoveryAuthCookie/);
    assert.match(recoveryServer, /getPasswordRecoveryStatus/);
  });
});
