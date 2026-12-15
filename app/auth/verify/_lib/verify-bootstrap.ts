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

async function runVerification(
  parsed: ParsedSignupVerifyParams
): Promise<VerifyBootstrapResult> {
  const supabase = createClient();

  if (parsed.kind === "auth_error") {
    clearSensitiveQueryParams();
    return {
      status: "error",
      message: parsed.message,
      redirectToSuccess: false,
      showResend: true,
    };
  }

  if (parsed.kind === "token_hash") {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: parsed.tokenHash,
      type: parsed.type,
    });
    clearSensitiveQueryParams();

    if (error) {
      // Already-confirmed accounts sometimes surface as session-less errors
      // after a prior successful verify — check session before failing hard.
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
        status: "error",
        message: mapVerifyOtpError(error.message),
        redirectToSuccess: false,
        showResend: true,
      };
    }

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
    const result = await consumeAuthCodeOnce(parsed.code);
    clearSensitiveQueryParams();

    if (result.ok === false) {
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
  clearSensitiveQueryParams();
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
  const key =
    parsed.kind === "token_hash"
      ? `token_hash:${parsed.type}:${parsed.tokenHash}`
      : parsed.kind === "pkce_code"
        ? `code:${parsed.code}`
        : parsed.kind === "auth_error"
          ? `error:${parsed.message}`
          : `none:${search}`;

  if (inFlight && inFlight.key === key) {
    return inFlight.promise;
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
}
