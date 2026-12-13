"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";

import { updatePasswordWithRecovery } from "@/app/auth/reset/actions";
import {
  bootstrapResetPasswordPage,
  cancelResetBootstrap,
  clearResetBootstrapCache,
} from "@/app/auth/reset/_lib/reset-bootstrap";
import {
  getPasswordRequirements,
  isPasswordStrongEnough,
  passwordsMatch,
} from "@/app/auth/reset/_lib/password";

type PageStatus = "loading" | "ready" | "invalid" | "success";

export default function ResetPasswordPage() {
  const [status, setStatus] = useState<PageStatus>("loading");
  const [gateMessage, setGateMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const submittedRef = useRef(false);

  const requirements = useMemo(
    () => getPasswordRequirements(password),
    [password]
  );

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const result = await bootstrapResetPasswordPage();
      if (cancelled) {
        return;
      }
      setStatus(result.status);
      setGateMessage(result.gateMessage);
    }

    void bootstrap();

    return () => {
      cancelled = true;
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

    submittedRef.current = true;
    setSubmitting(true);

    try {
      const result = await updatePasswordWithRecovery({
        password,
        confirmPassword,
      });

      if (result.ok === false) {
        submittedRef.current = false;
        setFormError(result.message);
        if (/invalid or has expired/i.test(result.message)) {
          setStatus("invalid");
          setGateMessage(result.message);
        }
        return;
      }

      clearResetBootstrapCache();
      setStatus("success");
    } catch {
      submittedRef.current = false;
      setFormError("Unable to update password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    try {
      await cancelResetBootstrap();
    } catch {
      // Best-effort cleanup.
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
              onClick={() => {
                void handleCancel();
              }}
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
              onClick={() => {
                void handleCancel();
              }}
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
