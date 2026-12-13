import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import {
  RECOVERY_GRANT_PURPOSE,
  RECOVERY_SIGNING_SECRET_MIN_LENGTH,
  createRecoveryGrant,
  grantMatchesCurrentSession,
  inspectSignedRecoveryGrant,
  resolveRecoverySigningSecret,
  verifyRecoveryGrant,
} from "./recovery-grant";

const STRONG_SECRET = "a".repeat(RECOVERY_SIGNING_SECRET_MIN_LENGTH);
const OTHER_SECRET = "b".repeat(RECOVERY_SIGNING_SECRET_MIN_LENGTH);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("valid signed grant verifies", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: STRONG_SECRET,
    nowSeconds: now,
    ttlSeconds: 600,
  });
  const result = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.payload.uid, "user-1");
    assert.equal(result.payload.sid, "session-1");
    assert.equal(result.payload.pur, RECOVERY_GRANT_PURPOSE);
  }
});

pass("missing signing secret is rejected", () => {
  assert.deepEqual(resolveRecoverySigningSecret(undefined), {
    ok: false,
    reason: "missing_secret",
  });
  assert.deepEqual(resolveRecoverySigningSecret(""), {
    ok: false,
    reason: "missing_secret",
  });
  const result = verifyRecoveryGrant({
    token: "x.y",
    secret: undefined,
    userId: "user-1",
    sessionId: "session-1",
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "missing_secret");
  }
});

pass("weak signing secret is rejected", () => {
  assert.deepEqual(resolveRecoverySigningSecret("too-short"), {
    ok: false,
    reason: "weak_secret",
  });
  assert.throws(() =>
    createRecoveryGrant({
      userId: "user-1",
      sessionId: "session-1",
      secret: "short",
    })
  );
});

pass("modified cookie body is rejected", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  const [body, sig] = token.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      uid: "user-1",
      sid: "session-1",
      pur: RECOVERY_GRANT_PURPOSE,
      iat: now,
      exp: now + 99999,
    })
  ).toString("base64url");
  const result = verifyRecoveryGrant({
    token: `${tamperedPayload}.${sig}`,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "bad_signature");
  }
  assert.notEqual(body, tamperedPayload);
});

pass("forged cookie with wrong secret is rejected", () => {
  const now = 1_700_000_000;
  const forged = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: OTHER_SECRET,
    nowSeconds: now,
  });
  const result = verifyRecoveryGrant({
    token: forged,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "bad_signature");
  }
});

pass("invalid signature is rejected", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  const [body] = token.split(".");
  const result = verifyRecoveryGrant({
    token: `${body}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "bad_signature");
  }
});

pass("expired grant is rejected", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: STRONG_SECRET,
    nowSeconds: now,
    ttlSeconds: 60,
  });
  const result = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 61,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "expired");
  }
});

pass("wrong user is rejected", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  const result = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-2",
    sessionId: "session-1",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "wrong_user");
  }
});

pass("wrong session_id is rejected (session replacement / rotation-safe binding)", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-recovery",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  const result = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-after-ordinary-login",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "wrong_session");
  }
});

pass("refresh-token rotation does not affect session_id-bound grant", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "stable-session-id",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  // Access/refresh token values are not inputs to the grant; same session_id still passes.
  const afterRefresh = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "stable-session-id",
    nowSeconds: now + 120,
  });
  assert.equal(afterRefresh.ok, true);
});

pass("wrong recovery purpose is rejected", () => {
  const now = 1_700_000_000;
  const payload = {
    uid: "user-1",
    sid: "session-1",
    pur: "not_recovery",
    iat: now,
    exp: now + 600,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", STRONG_SECRET)
    .update(body, "utf8")
    .digest("base64url");
  const result = verifyRecoveryGrant({
    token: `${body}.${signature}`,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "wrong_purpose");
  }
});

pass("ordinary login rejection via session binding", () => {
  const now = 1_700_000_000;
  const recoveryGrant = createRecoveryGrant({
    userId: "user-1",
    sessionId: "recovery-session",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  const afterOrdinaryLogin = verifyRecoveryGrant({
    token: recoveryGrant,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "password-login-session",
    nowSeconds: now + 30,
  });
  assert.equal(afterOrdinaryLogin.ok, false);
  if (!afterOrdinaryLogin.ok) {
    assert.equal(afterOrdinaryLogin.reason, "wrong_session");
  }
});

pass("malformed and missing tokens are rejected", () => {
  assert.equal(
    verifyRecoveryGrant({
      token: null,
      secret: STRONG_SECRET,
      userId: "user-1",
      sessionId: "session-1",
    }).ok,
    false
  );
  assert.equal(
    verifyRecoveryGrant({
      token: "only-one-part",
      secret: STRONG_SECRET,
      userId: "user-1",
      sessionId: "session-1",
    }).ok,
    false
  );
});

pass("inspectSignedRecoveryGrant returns payload for expired matching grants", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-1",
    secret: STRONG_SECRET,
    nowSeconds: now,
    ttlSeconds: 60,
  });
  const inspected = inspectSignedRecoveryGrant({
    token,
    secret: STRONG_SECRET,
  });
  assert.equal(inspected.ok, true);
  if (inspected.ok) {
    assert.equal(
      grantMatchesCurrentSession(inspected.payload, "user-1", "session-1"),
      true
    );
    assert.equal(
      grantMatchesCurrentSession(inspected.payload, "user-1", "other"),
      false
    );
  }
  const verified = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-1",
    nowSeconds: now + 120,
  });
  assert.equal(verified.ok, false);
  if (!verified.ok) {
    assert.equal(verified.reason, "expired");
  }
});

pass("grant reuse across different session is rejected (no false single-use claim)", () => {
  const now = 1_700_000_000;
  const token = createRecoveryGrant({
    userId: "user-1",
    sessionId: "session-a",
    secret: STRONG_SECRET,
    nowSeconds: now,
  });
  // Same grant remains valid for the same session within TTL (not single-use).
  const first = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-a",
    nowSeconds: now + 5,
  });
  const second = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-a",
    nowSeconds: now + 10,
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  // After session replacement, reuse fails.
  const reusedElsewhere = verifyRecoveryGrant({
    token,
    secret: STRONG_SECRET,
    userId: "user-1",
    sessionId: "session-b",
    nowSeconds: now + 15,
  });
  assert.equal(reusedElsewhere.ok, false);
});

console.log("Recovery grant security tests complete.");
