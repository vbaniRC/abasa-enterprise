export type PasswordRequirement = {
  label: string;
  valid: boolean;
};

export function getPasswordRequirements(password: string): PasswordRequirement[] {
  return [
    { label: "At least 8 characters", valid: password.length >= 8 },
    { label: "One uppercase letter", valid: /[A-Z]/.test(password) },
    { label: "One number", valid: /[0-9]/.test(password) },
    { label: "One special character", valid: /[^A-Za-z0-9]/.test(password) },
  ];
}

export function isPasswordStrongEnough(password: string): boolean {
  return getPasswordRequirements(password).every((requirement) => requirement.valid);
}

export function passwordsMatch(password: string, confirmPassword: string): boolean {
  return password.length > 0 && password === confirmPassword;
}

/** HttpOnly cookie set only after a server-side recovery PKCE exchange. */
export const RECOVERY_AUTH_COOKIE = "abasa_pw_recovery";

/** Max age for recovery authorization (10 minutes). */
export const RECOVERY_AUTH_MAX_AGE_SECONDS = 60 * 10;

export type RecoveryGateInput = {
  urlError: string | null;
  urlErrorDescription: string | null;
  hasRecoveryCode: boolean;
  /** Server confirmed redirectType === "recovery" for this request. */
  serverRecoveryAuthorized: boolean;
  exchangeErrorMessage: string | null;
};

export type RecoveryGateResult =
  | { status: "authorized" }
  | { status: "invalid"; message: string }
  | { status: "pending" };

/**
 * Client-side gate for UI state only.
 * Authorization proof must come from serverRecoveryAuthorized (httpOnly cookie
 * + verified recovery exchange). Client storage / markers are never accepted.
 */
export function evaluateRecoveryGate(input: RecoveryGateInput): RecoveryGateResult {
  if (input.urlError) {
    return {
      status: "invalid",
      message:
        input.urlErrorDescription?.replace(/\+/g, " ") ||
        "This password recovery link is invalid or has expired.",
    };
  }

  if (input.exchangeErrorMessage) {
    return {
      status: "invalid",
      message: input.exchangeErrorMessage,
    };
  }

  if (input.serverRecoveryAuthorized) {
    return { status: "authorized" };
  }

  if (input.hasRecoveryCode) {
    return { status: "pending" };
  }

  return {
    status: "invalid",
    message:
      "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
  };
}

/**
 * Cookie payload: `${userId}.${sessionFingerprint}`.
 * Fingerprint uses the refresh token so a later ordinary login (new session)
 * cannot reuse a leftover recovery cookie, while mid-flow access-token
 * refresh does not immediately invalidate recovery.
 */
export function buildRecoveryAuthCookieValue(
  userId: string,
  refreshToken: string
): string {
  return `${userId}.${fingerprintSessionToken(refreshToken)}`;
}

export function fingerprintSessionToken(token: string): string {
  if (!token || token.length < 16) {
    return "";
  }
  return token.slice(-48);
}

/**
 * Recovery cookie must match both the authenticated user id and the current
 * session refresh-token fingerprint (cross-user + cross-session isolation).
 */
export function recoveryCookieMatchesSession(
  cookieValue: string | null | undefined,
  userId: string | null | undefined,
  refreshToken: string | null | undefined
): boolean {
  if (!cookieValue || !userId || !refreshToken) {
    return false;
  }
  const expected = buildRecoveryAuthCookieValue(userId, refreshToken);
  return cookieValue === expected;
}

/**
 * Cross-user check: cookie user id segment must equal the authenticated user.
 */
export function recoveryCookieMatchesUser(
  cookieValue: string | null | undefined,
  userId: string | null | undefined
): boolean {
  if (!cookieValue || !userId) {
    return false;
  }
  const [cookieUserId] = cookieValue.split(".");
  return cookieUserId === userId;
}

export function isRecoveryRedirectType(
  redirectType: string | null | undefined
): boolean {
  return redirectType === "recovery";
}
