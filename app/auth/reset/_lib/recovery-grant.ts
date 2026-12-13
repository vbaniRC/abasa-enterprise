import { createHmac, timingSafeEqual } from "node:crypto";

/** Cookie / grant purpose claim — rejects unrelated signed blobs. */
export const RECOVERY_GRANT_PURPOSE = "password_recovery";

/** Minimum length for ABASA_RECOVERY_SIGNING_SECRET. */
export const RECOVERY_SIGNING_SECRET_MIN_LENGTH = 32;

export type RecoveryGrantPayload = {
  uid: string;
  sid: string;
  pur: typeof RECOVERY_GRANT_PURPOSE;
  iat: number;
  exp: number;
};

export type RecoveryGrantVerifyOk = {
  ok: true;
  payload: RecoveryGrantPayload;
};

export type RecoveryGrantVerifyFail = {
  ok: false;
  reason:
    | "missing_secret"
    | "weak_secret"
    | "malformed"
    | "bad_signature"
    | "expired"
    | "wrong_purpose"
    | "wrong_user"
    | "wrong_session"
    | "invalid_payload";
};

/**
 * Fail-closed secret validation. Never log the secret value.
 */
export function resolveRecoverySigningSecret(
  secret: string | undefined | null
): { ok: true; secret: string } | { ok: false; reason: "missing_secret" | "weak_secret" } {
  if (secret == null || secret === "") {
    return { ok: false, reason: "missing_secret" };
  }
  if (secret.length < RECOVERY_SIGNING_SECRET_MIN_LENGTH) {
    return { ok: false, reason: "weak_secret" };
  }
  return { ok: true, secret };
}

function base64UrlEncode(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function signBody(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("base64url");
}

function signaturesMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Create an HMAC-SHA256 signed recovery grant.
 * Format: `<base64url(json)>.<base64url(hmac)>`
 */
export function createRecoveryGrant(input: {
  userId: string;
  sessionId: string;
  secret: string;
  nowSeconds?: number;
  ttlSeconds?: number;
}): string {
  const resolved = resolveRecoverySigningSecret(input.secret);
  if (resolved.ok === false) {
    throw new Error(`Recovery signing secret is ${resolved.reason.replace("_", " ")}.`);
  }

  if (!input.userId || !input.sessionId) {
    throw new Error("Recovery grant requires userId and sessionId.");
  }

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = input.ttlSeconds ?? 60 * 10;

  const payload: RecoveryGrantPayload = {
    uid: input.userId,
    sid: input.sessionId,
    pur: RECOVERY_GRANT_PURPOSE,
    iat: now,
    exp: now + ttl,
  };

  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = signBody(body, resolved.secret);
  return `${body}.${signature}`;
}

/**
 * Decode a signature-valid recovery grant without enforcing expiry/user/session.
 * Used to decide whether an invalid grant still belongs to the current session.
 */
export function inspectSignedRecoveryGrant(input: {
  token: string | null | undefined;
  secret: string | undefined | null;
}):
  | { ok: true; payload: RecoveryGrantPayload }
  | RecoveryGrantVerifyFail {
  const resolved = resolveRecoverySigningSecret(input.secret);
  if (resolved.ok === false) {
    return { ok: false, reason: resolved.reason };
  }

  if (!input.token || typeof input.token !== "string") {
    return { ok: false, reason: "malformed" };
  }

  const parts = input.token.split(".");
  if (parts.length !== 2) {
    return { ok: false, reason: "malformed" };
  }

  const [body, providedSignature] = parts;
  if (!body || !providedSignature) {
    return { ok: false, reason: "malformed" };
  }

  const expectedSignature = signBody(body, resolved.secret);
  if (!signaturesMatch(expectedSignature, providedSignature)) {
    return { ok: false, reason: "bad_signature" };
  }

  let payload: RecoveryGrantPayload;
  try {
    const json = Buffer.from(body, "base64url").toString("utf8");
    payload = JSON.parse(json) as RecoveryGrantPayload;
  } catch {
    return { ok: false, reason: "invalid_payload" };
  }

  if (
    typeof payload.uid !== "string" ||
    typeof payload.sid !== "string" ||
    typeof payload.pur !== "string" ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number"
  ) {
    return { ok: false, reason: "invalid_payload" };
  }

  if (payload.pur !== RECOVERY_GRANT_PURPOSE) {
    return { ok: false, reason: "wrong_purpose" };
  }

  return { ok: true, payload };
}

/**
 * Verify a signed recovery grant against the expected user and session.
 */
export function verifyRecoveryGrant(input: {
  token: string | null | undefined;
  secret: string | undefined | null;
  userId: string;
  sessionId: string;
  nowSeconds?: number;
}): RecoveryGrantVerifyOk | RecoveryGrantVerifyFail {
  const inspected = inspectSignedRecoveryGrant({
    token: input.token,
    secret: input.secret,
  });
  if (inspected.ok === false) {
    return inspected;
  }

  const payload = inspected.payload;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (payload.exp < now || payload.iat > now + 60) {
    return { ok: false, reason: "expired" };
  }

  if (payload.uid !== input.userId) {
    return { ok: false, reason: "wrong_user" };
  }

  if (payload.sid !== input.sessionId) {
    return { ok: false, reason: "wrong_session" };
  }

  return { ok: true, payload };
}

/** True when a signature-valid grant belongs to this user+session (even if expired). */
export function grantMatchesCurrentSession(
  payload: RecoveryGrantPayload,
  userId: string,
  sessionId: string
): boolean {
  return payload.uid === userId && payload.sid === sessionId;
}
