import {
  cancelPasswordRecovery,
  consumeAuthCode,
  getPasswordRecoveryStatus,
  rejectNonRecoverySession,
} from "@/app/auth/reset/actions";
import { consumeRecoveryTokenHashOnce } from "@/app/auth/reset/_lib/consume-recovery-token-once";
import { evaluateRecoveryGate } from "@/app/auth/reset/_lib/password";
import {
  parseRecoverySearchParams,
  stripSensitiveRecoverySearch,
} from "@/app/auth/reset/_lib/recovery-token";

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
    search: params.toString(),
    code: params.get("code"),
    error: params.get("error"),
    errorDescription: params.get("error_description"),
  };
}

function clearRecoveryQueryParams() {
  const url = new URL(window.location.href);
  const stripped = stripSensitiveRecoverySearch(
    url.pathname,
    url.searchParams
  );
  window.history.replaceState({}, document.title, stripped);
}

/**
 * Single-flight bootstrap so React Strict Mode remounts share one in-flight
 * PKCE exchange or branded token_hash verify. Completed results are not
 * cached — later remounts re-check server status (e.g. browser Back after a
 * successful reset).
 */
export function bootstrapResetPasswordPage(): Promise<ResetBootstrapResult> {
  const { search, code, error, errorDescription } = readUrlAuthParams();
  const parsed = parseRecoverySearchParams(search);

  const key =
    parsed.kind === "token_hash"
      ? `token_hash:${parsed.tokenHash}`
      : parsed.kind === "pkce_code"
        ? `code:${parsed.code}`
        : parsed.kind === "auth_error"
          ? `auth_error:${parsed.message}`
          : `status:${error ?? ""}:${errorDescription ?? ""}`;

  if (inFlight && inFlight.key === key) {
    return inFlight.promise;
  }

  const promise = (async (): Promise<ResetBootstrapResult> => {
    try {
      let exchangeErrorMessage: string | null = null;
      let serverRecoveryAuthorized = false;
      let pendingExchange = false;

      if (parsed.kind === "auth_error") {
        clearRecoveryQueryParams();
        exchangeErrorMessage = parsed.message;
      } else if (parsed.kind === "token_hash") {
        pendingExchange = true;
        const result = await consumeRecoveryTokenHashOnce(parsed.tokenHash);
        clearRecoveryQueryParams();

        if (result.ok === false) {
          exchangeErrorMessage = result.message;
        } else {
          serverRecoveryAuthorized = true;
        }
        pendingExchange = false;
      } else if (parsed.kind === "pkce_code" || code) {
        const exchangeCode =
          parsed.kind === "pkce_code" ? parsed.code : (code as string);
        pendingExchange = true;
        const result = await consumeAuthCode(exchangeCode);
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
        pendingExchange = false;
      } else {
        const statusResult = await getPasswordRecoveryStatus();
        serverRecoveryAuthorized = statusResult.authorized;
        if (statusResult.authorized === false) {
          exchangeErrorMessage = statusResult.message;
        }
      }

      const gate = evaluateRecoveryGate({
        urlError: parsed.kind === "auth_error" ? null : error,
        urlErrorDescription:
          parsed.kind === "auth_error" ? null : errorDescription,
        hasRecoveryCode: pendingExchange && !serverRecoveryAuthorized,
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
