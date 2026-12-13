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

/** HttpOnly cookie holding an HMAC-signed recovery grant (not readable by JS). */
export const RECOVERY_AUTH_COOKIE = "abasa_pw_recovery";

/** Max age for recovery authorization (10 minutes). */
export const RECOVERY_AUTH_MAX_AGE_SECONDS = 60 * 10;

export type RecoveryGateInput = {
  urlError: string | null;
  urlErrorDescription: string | null;
  hasRecoveryCode: boolean;
  /** Server confirmed a valid signed recovery grant for this request. */
  serverRecoveryAuthorized: boolean;
  exchangeErrorMessage: string | null;
};

export type RecoveryGateResult =
  | { status: "authorized" }
  | { status: "invalid"; message: string }
  | { status: "pending" };

/**
 * Client-side gate for UI state only.
 * Authorization proof must come from serverRecoveryAuthorized (signed httpOnly
 * grant). Client storage / markers are never accepted.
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

export function isRecoveryRedirectType(
  redirectType: string | null | undefined
): boolean {
  return redirectType === "recovery";
}
