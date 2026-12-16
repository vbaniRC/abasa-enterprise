/**
 * Pure helpers for branded password recovery (`token_hash` + verifyOtp type=recovery).
 * No network I/O. Never log token values.
 */

/** Only recovery is accepted on /auth/reset branded links. */
export const RECOVERY_VERIFY_OTP_TYPE = "recovery" as const;

export type RecoveryVerifyOtpType = typeof RECOVERY_VERIFY_OTP_TYPE;

/** Query keys that must never be logged and should be stripped after handling. */
export const RECOVERY_SENSITIVE_QUERY_KEYS = [
  "token_hash",
  "token",
  "code",
  "type",
  "access_token",
  "refresh_token",
  "provider_token",
  "provider_refresh_token",
] as const;

/** Redirect-shaped keys that must be ignored (open-redirect defence). */
export const RECOVERY_DISALLOWED_REDIRECT_QUERY_KEYS = [
  "redirect",
  "redirect_to",
  "redirectTo",
  "next",
  "returnTo",
  "return_to",
  "continue",
] as const;

export type ParsedRecoveryParams =
  | {
      kind: "token_hash";
      tokenHash: string;
      type: RecoveryVerifyOtpType;
    }
  | {
      kind: "pkce_code";
      code: string;
    }
  | {
      kind: "auth_error";
      message: string;
    }
  | {
      kind: "none";
    };

export function isAllowedRecoveryOtpType(
  value: string | null | undefined
): value is RecoveryVerifyOtpType {
  return value === RECOVERY_VERIFY_OTP_TYPE;
}

function firstParam(
  params: URLSearchParams,
  key: string
): string | null {
  const raw = params.get(key);
  if (raw == null) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Parse /auth/reset search params for branded recovery or legacy PKCE.
 * Ignores redirect-shaped params entirely.
 * Prefer token_hash over code when both are present (branded-link path).
 */
export function parseRecoverySearchParams(
  search: string | URLSearchParams
): ParsedRecoveryParams {
  const params =
    typeof search === "string"
      ? new URLSearchParams(
          search.startsWith("?") ? search.slice(1) : search
        )
      : search;

  const urlError = firstParam(params, "error");
  const urlErrorDescription = firstParam(params, "error_description");
  if (urlError) {
    return {
      kind: "auth_error",
      message: mapRecoveryAuthUrlError(urlError, urlErrorDescription),
    };
  }

  const tokenHash = firstParam(params, "token_hash");
  const typeRaw = firstParam(params, "type");
  if (tokenHash) {
    if (!isAllowedRecoveryOtpType(typeRaw)) {
      return {
        kind: "auth_error",
        message:
          "This password recovery link is missing a valid recovery type. Request a new reset email from the login page.",
      };
    }
    return {
      kind: "token_hash",
      tokenHash,
      type: typeRaw,
    };
  }

  const code = firstParam(params, "code");
  if (code) {
    return { kind: "pkce_code", code };
  }

  return { kind: "none" };
}

/**
 * Map GoTrue URL error params to user-safe recovery copy (no token leakage).
 */
export function mapRecoveryAuthUrlError(
  error: string,
  description: string | null
): string {
  const normalized = `${error} ${description ?? ""}`.toLowerCase();
  if (
    normalized.includes("expired") ||
    normalized.includes("otp_expired")
  ) {
    return "This password recovery link has expired. Request a new reset email from the login page.";
  }
  if (
    normalized.includes("access_denied") ||
    normalized.includes("invalid")
  ) {
    return "This password recovery link is invalid or has already been used.";
  }
  return "This password recovery link is invalid or has expired. Request a new reset email from the login page.";
}

/**
 * Map verifyOtp failures to user-safe recovery copy (no token leakage).
 */
export function mapRecoveryVerifyOtpError(
  message: string | null | undefined
): string {
  const normalized = String(message ?? "").toLowerCase();
  if (!normalized) {
    return "This password recovery link is invalid or has expired. Request a new reset email from the login page.";
  }
  if (
    normalized.includes("expired") ||
    normalized.includes("otp_expired")
  ) {
    return "This password recovery link has expired. Request a new reset email from the login page.";
  }
  if (
    normalized.includes("already") ||
    normalized.includes("been used") ||
    normalized.includes("reuse") ||
    normalized.includes("consumed")
  ) {
    return "This password recovery link has already been used. Request a new reset email from the login page.";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("token") ||
    normalized.includes("otp")
  ) {
    return "This password recovery link is invalid or has already been used.";
  }
  return "This password recovery link is invalid or has expired. Request a new reset email from the login page.";
}

/**
 * Return pathname + only non-sensitive, non-redirect query keys.
 * Used with history.replaceState so tokens leave the address bar.
 */
export function stripSensitiveRecoverySearch(
  pathname: string,
  search: string | URLSearchParams
): string {
  const params =
    typeof search === "string"
      ? new URLSearchParams(
          search.startsWith("?") ? search.slice(1) : search
        )
      : new URLSearchParams(search.toString());

  for (const key of RECOVERY_SENSITIVE_QUERY_KEYS) {
    params.delete(key);
  }
  for (const key of RECOVERY_DISALLOWED_REDIRECT_QUERY_KEYS) {
    params.delete(key);
  }
  params.delete("error");
  params.delete("error_description");
  params.delete("error_code");

  const next = params.toString();
  return next ? `${pathname}?${next}` : pathname;
}
