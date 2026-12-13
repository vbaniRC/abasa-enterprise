import {
  cancelPasswordRecovery,
  consumeAuthCode,
  getPasswordRecoveryStatus,
  rejectNonRecoverySession,
} from "@/app/auth/reset/actions";
import { evaluateRecoveryGate } from "@/app/auth/reset/_lib/password";

export type ResetBootstrapResult = {
  status: "ready" | "invalid";
  gateMessage: string;
};

type InFlight = {
  key: string;
  promise: Promise<ResetBootstrapResult>;
};

let inFlight: InFlight | null = null;

function readUrlAuthParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    code: params.get("code"),
    error: params.get("error"),
    errorDescription: params.get("error_description"),
  };
}

function clearRecoveryQueryParams() {
  const url = new URL(window.location.href);
  url.searchParams.delete("code");
  url.searchParams.delete("error");
  url.searchParams.delete("error_description");
  window.history.replaceState({}, document.title, url.pathname);
}

/**
 * Single-flight bootstrap so React Strict Mode remounts share one in-flight
 * PKCE exchange. Completed results are not cached — later remounts re-check
 * server status (e.g. browser Back after a successful reset).
 */
export function bootstrapResetPasswordPage(): Promise<ResetBootstrapResult> {
  const { code, error, errorDescription } = readUrlAuthParams();
  const key = code
    ? `code:${code}`
    : `status:${error ?? ""}:${errorDescription ?? ""}`;

  if (inFlight && inFlight.key === key) {
    return inFlight.promise;
  }

  const promise = (async (): Promise<ResetBootstrapResult> => {
    try {
      let exchangeErrorMessage: string | null = null;
      let serverRecoveryAuthorized = false;

      if (code) {
        const result = await consumeAuthCode(code);
        clearRecoveryQueryParams();

        if (result.ok === false) {
          exchangeErrorMessage = result.message;
        } else if (result.type === "recovery") {
          serverRecoveryAuthorized = true;
        } else {
          await rejectNonRecoverySession();
          exchangeErrorMessage =
            "This link is not a valid password recovery link.";
        }
      } else {
        const statusResult = await getPasswordRecoveryStatus();
        serverRecoveryAuthorized = statusResult.authorized;
        if (statusResult.authorized === false) {
          exchangeErrorMessage = statusResult.message;
        }
      }

      const gate = evaluateRecoveryGate({
        urlError: error,
        urlErrorDescription: errorDescription,
        hasRecoveryCode:
          Boolean(code) && !exchangeErrorMessage && !serverRecoveryAuthorized,
        serverRecoveryAuthorized,
        exchangeErrorMessage: serverRecoveryAuthorized
          ? null
          : exchangeErrorMessage,
      });

      if (gate.status === "authorized") {
        return { status: "ready", gateMessage: "" };
      }

      if (gate.status === "pending") {
        return {
          status: "invalid",
          gateMessage:
            "Unable to complete password recovery. Request a new reset email.",
        };
      }

      return { status: "invalid", gateMessage: gate.message };
    } catch {
      return {
        status: "invalid",
        gateMessage:
          "Unable to start password recovery. Request a new reset email from the login page.",
      };
    }
  })();

  inFlight = { key, promise };
  void promise.finally(() => {
    if (inFlight?.promise === promise) {
      inFlight = null;
    }
  });
  return promise;
}

export function clearResetBootstrapCache() {
  inFlight = null;
}

export async function cancelResetBootstrap() {
  clearResetBootstrapCache();
  await cancelPasswordRecovery();
}
