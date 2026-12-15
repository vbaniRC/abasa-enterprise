/**
 * Pure helpers for branded signup verification (`token_hash` + verifyOtp).
 * No network I/O. Never log token values.
 */

/** Fixed post-success destination — never take redirect targets from the URL. */
export const SIGNUP_VERIFY_SUCCESS_PATH = "/dashboard" as const;

/**
 * OTP types accepted on /auth/verify for signup / email confirmation.
 *
 * Installed `@supabase/auth-js` documents `type: 'email'` for token_hash
 * verification and marks `signup` / `magiclink` as deprecated aliases.
 * We still accept `signup` so older template copies keep working.
 */
export const SIGNUP_VERIFY_OTP_TYPES = ["email", "signup"] as const;

export type SignupVerifyOtpType = (typeof SIGNUP_VERIFY_OTP_TYPES)[number];

/** Query keys that must never be logged and should be stripped after handling. */
export const SENSITIVE_AUTH_QUERY_KEYS = [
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
export const DISALLOWED_REDIRECT_QUERY_KEYS = [
  "redirect",
  "redirect_to",
  "redirectTo",
  "next",
  "returnTo",
  "return_to",
  "continue",
] as const;

export type ParsedSignupVerifyParams =
  | {
      kind: "token_hash";
      tokenHash: string;
      type: SignupVerifyOtpType;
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

export function isAllowedSignupOtpType(
  value: string | null | undefined
): value is SignupVerifyOtpType {
  if (!value) return false;
  return (SIGNUP_VERIFY_OTP_TYPES as readonly string[]).includes(value);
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
 * Parse /auth/verify search params. Ignores redirect-shaped params entirely.
 * Prefer token_hash over code when both are present (branded-link path).
 */
export function parseSignupVerifySearchParams(
  search: string | URLSearchParams
): ParsedSignupVerifyParams {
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
      message: mapAuthUrlError(urlError, urlErrorDescription),
    };
  }

  const tokenHash = firstParam(params, "token_hash");
  const typeRaw = firstParam(params, "type");
  if (tokenHash) {
    if (!isAllowedSignupOtpType(typeRaw)) {
      return {
        kind: "auth_error",
        message:
          "This verification link is missing a valid confirmation type. Request a new email.",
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

export function mapAuthUrlError(
  error: string,
  description: string | null
): string {
  const normalized = `${error} ${description ?? ""}`.toLowerCase();
  if (
    normalized.includes("expired") ||
    normalized.includes("otp_expired")
  ) {
    return "This verification link has expired. Request a new email.";
  }
  if (
    normalized.includes("access_denied") ||
    normalized.includes("invalid")
  ) {
    return "This verification link is invalid or has already been used.";
  }
  // Never echo raw tokens; description from IdP is usually safe but keep generic.
  return "This verification link is invalid or has expired.";
}

/**
 * Map verifyOtp / exchange failures to user-safe copy (no token leakage).
 */
export function mapVerifyOtpError(message: string | null | undefined): string {
  const normalized = String(message ?? "").toLowerCase();
  if (!normalized) {
    return "Unable to verify your email. Request a new confirmation link.";
  }
  if (
    normalized.includes("expired") ||
    normalized.includes("otp_expired")
  ) {
    return "This verification link has expired. Request a new email.";
  }
  if (
    normalized.includes("already") ||
    normalized.includes("confirmed") ||
    normalized.includes("been used") ||
    normalized.includes("reuse")
  ) {
    return "This verification link has already been used. Try signing in.";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("token") ||
    normalized.includes("otp")
  ) {
    return "This verification link is invalid or has already been used.";
  }
  return "Unable to verify your email. Request a new confirmation link.";
}

/**
 * Return pathname + only non-sensitive, non-redirect query keys.
 * Used with history.replaceState so tokens leave the address bar.
 */
export function stripSensitiveAuthSearch(
  pathname: string,
  search: string | URLSearchParams
): string {
  const params =
    typeof search === "string"
      ? new URLSearchParams(
          search.startsWith("?") ? search.slice(1) : search
        )
      : new URLSearchParams(search.toString());

  for (const key of SENSITIVE_AUTH_QUERY_KEYS) {
    params.delete(key);
  }
  for (const key of DISALLOWED_REDIRECT_QUERY_KEYS) {
    params.delete(key);
  }
  // Also drop GoTrue error leftovers after we've shown them.
  params.delete("error");
  params.delete("error_description");
  params.delete("error_code");

  const next = params.toString();
  return next ? `${pathname}?${next}` : pathname;
}

/** Success path is a fixed app route — never derived from query input. */
export function resolveSignupVerifySuccessPath(
  _search?: string | URLSearchParams
): typeof SIGNUP_VERIFY_SUCCESS_PATH {
  void _search;
  return SIGNUP_VERIFY_SUCCESS_PATH;
}
