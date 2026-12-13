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

export type RecoveryGateInput = {
  urlError: string | null;
  urlErrorDescription: string | null;
  hasRecoveryCode: boolean;
  exchangeErrorMessage: string | null;
  redirectType: string | null;
  passwordRecoveryEventReceived: boolean;
  recoveryMarkerPresent: boolean;
};

export type RecoveryGateResult =
  | { status: "authorized" }
  | { status: "invalid"; message: string }
  | { status: "pending" };

/**
 * Authorizes the password-reset form only after a recovery-authenticated
 * exchange or PASSWORD_RECOVERY event. A normal signed-in session is not enough.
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

  if (
    input.redirectType === "recovery" ||
    input.passwordRecoveryEventReceived ||
    input.recoveryMarkerPresent
  ) {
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

export const RECOVERY_SESSION_MARKER_KEY = "abasa_password_recovery";
