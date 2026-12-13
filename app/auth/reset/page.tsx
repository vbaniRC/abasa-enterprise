"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";

import { createRecoveryBrowserClient } from "@/app/auth/reset/_lib/recovery-client";
import {
  RECOVERY_SESSION_MARKER_KEY,
  evaluateRecoveryGate,
  getPasswordRequirements,
  isPasswordStrongEnough,
  passwordsMatch,
} from "@/app/auth/reset/_lib/password";

type PageStatus = "loading" | "ready" | "invalid" | "success";
type RecoveryClient = ReturnType<typeof createRecoveryBrowserClient>;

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

export default function ResetPasswordPage() {
  const [status, setStatus] = useState<PageStatus>("loading");
  const [gateMessage, setGateMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const clientRef = useRef<RecoveryClient | null>(null);
  const submittedRef = useRef(false);
  const recoveryEventRef = useRef(false);

  const requirements = useMemo(
    () => getPasswordRequirements(password),
    [password]
  );

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    async function bootstrap() {
      try {
        const supabase = createRecoveryBrowserClient();
        clientRef.current = supabase;

        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((event) => {
          if (event === "PASSWORD_RECOVERY") {
            recoveryEventRef.current = true;
            try {
              sessionStorage.setItem(RECOVERY_SESSION_MARKER_KEY, "1");
            } catch {
              // sessionStorage may be unavailable; event flag still authorizes.
            }
            if (!cancelled) {
              setStatus("ready");
              setGateMessage("");
            }
          }
        });
        unsubscribe = () => subscription.unsubscribe();

        const { code, error, errorDescription } = readUrlAuthParams();
        let exchangeErrorMessage: string | null = null;
        let redirectType: string | null = null;

        if (code) {
          const { data, error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);

          if (exchangeError) {
            exchangeErrorMessage =
              exchangeError.message ||
              "This password recovery link is invalid or has already been used.";
          } else {
            redirectType =
              typeof (data as { redirectType?: string | null } | null)
                ?.redirectType === "string"
                ? ((data as { redirectType?: string | null }).redirectType ??
                  null)
                : null;

            if (redirectType === "recovery") {
              recoveryEventRef.current = true;
              try {
                sessionStorage.setItem(RECOVERY_SESSION_MARKER_KEY, "1");
              } catch {
                // ignore
              }
            }
          }

          clearRecoveryQueryParams();
        }

        let recoveryMarkerPresent = false;
        try {
          recoveryMarkerPresent =
            sessionStorage.getItem(RECOVERY_SESSION_MARKER_KEY) === "1";
        } catch {
          recoveryMarkerPresent = false;
        }

        const gate = evaluateRecoveryGate({
          urlError: error,
          urlErrorDescription: errorDescription,
          hasRecoveryCode: Boolean(code),
          exchangeErrorMessage,
          redirectType,
          passwordRecoveryEventReceived: recoveryEventRef.current,
          recoveryMarkerPresent,
        });

        if (cancelled) {
          return;
        }

        if (gate.status === "authorized") {
          setStatus("ready");
          setGateMessage("");
          return;
        }

        if (gate.status === "invalid") {
          setStatus("invalid");
          setGateMessage(gate.message);
          return;
        }

        // Code present but redirectType not yet resolved via event — brief wait.
        window.setTimeout(() => {
          if (cancelled || recoveryEventRef.current) {
            return;
          }
          const lateGate = evaluateRecoveryGate({
            urlError: error,
            urlErrorDescription: errorDescription,
            hasRecoveryCode: false,
            exchangeErrorMessage,
            redirectType,
            passwordRecoveryEventReceived: recoveryEventRef.current,
            recoveryMarkerPresent,
          });
          if (lateGate.status === "authorized") {
            setStatus("ready");
            setGateMessage("");
            return;
          }
          setStatus("invalid");
          setGateMessage(
            lateGate.status === "invalid"
              ? lateGate.message
              : "This password recovery link is invalid or has expired."
          );
        }, 250);
      } catch {
        if (!cancelled) {
          setStatus("invalid");
          setGateMessage(
            "Unable to start password recovery. Request a new reset email from the login page."
          );
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");

    if (submittedRef.current || submitting || status !== "ready") {
      return;
    }

    if (!passwordsMatch(password, confirmPassword)) {
      setFormError("Passwords do not match.");
      return;
    }

    if (!isPasswordStrongEnough(password)) {
      setFormError("Choose a stronger password that meets every requirement.");
      return;
    }

    const supabase = clientRef.current;
    if (!supabase) {
      setFormError("Recovery session is not ready. Open a fresh reset link.");
      return;
    }

    let recoveryMarkerPresent = false;
    try {
      recoveryMarkerPresent =
        sessionStorage.getItem(RECOVERY_SESSION_MARKER_KEY) === "1";
    } catch {
      recoveryMarkerPresent = false;
    }

    if (!recoveryEventRef.current && !recoveryMarkerPresent) {
      setStatus("invalid");
      setGateMessage(
        "This password recovery link is invalid or has expired. Request a new reset email from the login page."
      );
      return;
    }

    submittedRef.current = true;
    setSubmitting(true);

    try {
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        submittedRef.current = false;
        setFormError(error.message || "Unable to update password.");
        setSubmitting(false);
        return;
      }

      try {
        sessionStorage.removeItem(RECOVERY_SESSION_MARKER_KEY);
      } catch {
        // ignore
      }

      await supabase.auth.signOut();
      setStatus("success");
    } catch {
      submittedRef.current = false;
      setFormError("Unable to update password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-black/40 border border-white/10 rounded-xl p-8 space-y-6 shadow-xl">
        <h1 className="text-2xl font-semibold text-white">Reset password</h1>

        {status === "loading" ? (
          <p className="text-gray-400 text-sm">Validating recovery link…</p>
        ) : null}

        {status === "invalid" ? (
          <div className="space-y-4">
            <p className="text-red-500 text-sm">{gateMessage}</p>
            <Link
              href="/auth/login"
              className="inline-flex w-full items-center justify-center rounded-md bg-white px-3 py-2 text-sm font-medium text-black hover:bg-gray-200 transition"
            >
              Back to login
            </Link>
          </div>
        ) : null}

        {status === "success" ? (
          <div className="space-y-4">
            <p className="text-green-500 text-sm">
              Your password was updated. Sign in with your new password.
            </p>
            <Link
              href="/auth/login"
              className="inline-flex w-full items-center justify-center rounded-md bg-white px-3 py-2 text-sm font-medium text-black hover:bg-gray-200 transition"
            >
              Go to login
            </Link>
          </div>
        ) : null}

        {status === "ready" ? (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="flex flex-col space-y-2">
              <label
                htmlFor="password"
                className="text-sm font-medium text-gray-200"
              >
                New password
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyUp={(event) =>
                    setCapsLock(event.getModifierState("CapsLock"))
                  }
                  className="w-full rounded-md bg-black/40 border border-white/10 px-3 py-2 pr-10 text-sm text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-white/20"
                  placeholder="New password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-3 top-2 text-gray-400 hover:text-white"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {capsLock ? (
                <p className="text-xs text-yellow-400">Caps Lock is ON</p>
              ) : null}
            </div>

            <div className="flex flex-col space-y-2">
              <label
                htmlFor="confirmPassword"
                className="text-sm font-medium text-gray-200"
              >
                Confirm password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="w-full rounded-md bg-black/40 border border-white/10 px-3 py-2 text-sm text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-white/20"
                placeholder="Confirm password"
              />
            </div>

            <ul className="space-y-1">
              {requirements.map((requirement) => (
                <li
                  key={requirement.label}
                  className={`text-xs ${
                    requirement.valid ? "text-green-500" : "text-gray-500"
                  }`}
                >
                  {requirement.valid ? "✓" : "○"} {requirement.label}
                </li>
              ))}
            </ul>

            {formError ? (
              <p className="text-red-500 text-sm">{formError}</p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-white text-black py-2 rounded-md text-sm font-medium hover:bg-gray-200 transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Updating…" : "Update password"}
            </button>

            <Link
              href="/auth/login"
              className="block text-center text-gray-400 text-sm hover:text-white transition underline-offset-2 hover:underline"
            >
              Back to login
            </Link>
          </form>
        ) : null}
      </div>
    </div>
  );
}
