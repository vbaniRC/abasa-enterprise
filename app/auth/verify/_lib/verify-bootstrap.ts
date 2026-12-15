/**
 * Single-flight branded / legacy signup verification bootstrap.
 * Never logs token values.
 */

import { createClient } from "@/utils/supabase/client";
import { consumeAuthCodeOnce } from "@/app/auth/reset/_lib/consume-code-once";

import {
  mapVerifyOtpError,
  parseSignupVerifySearchParams,
  stripSensitiveAuthSearch,
  type ParsedSignupVerifyParams,
} from "./verify-signup";

export type VerifyBootstrapStatus =
  | "success"
  | "waiting"
  | "error";

export type VerifyBootstrapResult = {
  status: VerifyBootstrapStatus;
  message: string;
  /** When true, UI should navigate to the fixed success path. */
  redirectToSuccess: boolean;
  /** Show resend controls when waiting or recoverable error. */
  showResend: boolean;
};

type InFlight = {
  key: string;
  promise: Promise<VerifyBootstrapResult>;
};

let inFlight: InFlight | null = null;
/**
 * One-shot result for a remount that lands after URL strip + settle.
 * Cleared on first empty-param reuse so later /auth/verify visits re-check.
 */
let lastCompleted: Promise<VerifyBootstrapResult> | null = null;

function readSearch(): string {
  if (typeof window === "undefined") return "";
  return window.location.search;
}

function clearSensitiveQueryParams() {
  if (typeof window === "undefined") return;
  const cleaned = stripSensitiveAuthSearch(
    window.location.pathname,
    window.location.search
  );
  window.history.replaceState({}, document.title, cleaned);
}

function alreadyConfirmedUser(
  user: { email_confirmed_at?: string | null } | null
): boolean {
  return Boolean(user?.email_confirmed_at);
}

function verificationKey(
  parsed: ParsedSignupVerifyParams,
  search: string
): string {
  if (parsed.kind === "token_hash") {
    return `token_hash:${parsed.type}:${parsed.tokenHash}`;
  }
  if (parsed.kind === "pkce_code") {
    return `code:${parsed.code}`;
  }
  if (parsed.kind === "auth_error") {
    return `error:${parsed.message}`;
  }
  return `none:${search}`;
}

async function runVerification(
  parsed: ParsedSignupVerifyParams
): Promise<VerifyBootstrapResult> {
  if (parsed.kind === "auth_error") {
    return {
      status: "error",
      message: parsed.message,
      redirectToSuccess: false,
      showResend: true,
    };
  }

  if (parsed.kind === "token_hash") {
    // URL was already stripped in bootstrapSignupVerify before any client.
    const supabase = createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: parsed.tokenHash,
      type: parsed.type,
    });

    if (error) {
      // Do not treat an unrelated already-confirmed browser session as success
      // for this link — failures must surface the verification error.
      return {
        status: "error",
        message: mapVerifyOtpError(error.message),
        redirectToSuccess: false,
        showResend: true,
      };
    }

    // Success is gated only on the verifyOtp response for this token_hash.
    if (data.session || alreadyConfirmedUser(data.user)) {
      return {
        status: "success",
        message: "",
        redirectToSuccess: true,
        showResend: false,
      };
    }

    return {
      status: "error",
      message: mapVerifyOtpError("invalid token"),
      redirectToSuccess: false,
      showResend: true,
    };
  }

  if (parsed.kind === "pkce_code") {
    // Do not create a browser client while exchanging — createBrowserClient
    // defaults to detectSessionInUrl and would race this one-time code.
    // Sensitive params were already stripped before this async work started.
    const result = await consumeAuthCodeOnce(parsed.code);

    if (result.ok === false) {
      return {
        status: "error",
        message: mapVerifyOtpError(result.message),
        redirectToSuccess: false,
        showResend: true,
      };
    }

    // Signup confirmation should never land as recovery; still send confirmed
    // users to the fixed dashboard path (never open-redirect).
    return {
      status: "success",
      message: "",
      redirectToSuccess: true,
      showResend: false,
    };
  }

  // No verification params — preserve waiting / already-confirmed behaviour.
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (alreadyConfirmedUser(user)) {
    return {
      status: "success",
      message: "",
      redirectToSuccess: true,
      showResend: false,
    };
  }

  return {
    status: "waiting",
    message: "",
    redirectToSuccess: false,
    showResend: true,
  };
}

/**
 * Single-flight so React Strict Mode remounts share one verifyOtp /
 * exchange attempt and do not replay a one-time token.
 */
export function bootstrapSignupVerify(): Promise<VerifyBootstrapResult> {
  const search = readSearch();
  const parsed = parseSignupVerifySearchParams(search);

  // After the first mount strips auth params, remounts see kind "none".
  // Join the pending verification, or consume the one-shot settled result,
  // instead of falling through to the waiting / getUser path.
  if (parsed.kind === "none") {
    if (inFlight) {
      return inFlight.promise;
    }
    if (lastCompleted) {
      const settled = lastCompleted;
      lastCompleted = null;
      return settled;
    }
  }

  const key = verificationKey(parsed, search);

  if (inFlight && inFlight.key === key) {
    return inFlight.promise;
  }

  // Strip auth params synchronously before any browser client can observe
  // `code` / `token_hash` and auto-exchange via detectSessionInUrl.
  if (
    parsed.kind === "pkce_code" ||
    parsed.kind === "token_hash" ||
    parsed.kind === "auth_error"
  ) {
    clearSensitiveQueryParams();
  }

  const promise = runVerification(parsed).catch((): VerifyBootstrapResult => {
    clearSensitiveQueryParams();
    return {
      status: "error",
      message: mapVerifyOtpError(null),
      redirectToSuccess: false,
      showResend: true,
    };
  });

  inFlight = { key, promise };
  // Only retain for auth-link attempts — not bare waiting visits.
  if (parsed.kind !== "none") {
    lastCompleted = promise;
  }
  void promise.finally(() => {
    if (inFlight?.promise === promise) {
      inFlight = null;
    }
  });
  return promise;
}

/** Test / teardown helper — not used in production UI. */
export function clearVerifyBootstrapCache() {
  inFlight = null;
  lastCompleted = null;
}
