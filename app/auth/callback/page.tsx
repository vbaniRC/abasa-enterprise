"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { createRecoveryBrowserClient } from "@/app/auth/reset/_lib/recovery-client";
import { RECOVERY_SESSION_MARKER_KEY } from "@/app/auth/reset/_lib/password";

/**
 * Minimal auth callback for PKCE redirects.
 * Password recovery is normally redirected to /auth/reset; this page still
 * completes a recovery code exchange if a recovery link lands here first.
 */
export default function CallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Processing authentication…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function handleCallback() {
      try {
        const params = new URLSearchParams(window.location.search);
        const code = params.get("code");
        const error = params.get("error");
        const errorDescription = params.get("error_description");

        if (error) {
          if (!cancelled) {
            setFailed(true);
            setMessage(
              errorDescription?.replace(/\+/g, " ") ||
                "Authentication link is invalid or has expired."
            );
          }
          return;
        }

        if (!code) {
          if (!cancelled) {
            setFailed(true);
            setMessage("No authentication code was provided.");
          }
          return;
        }

        const supabase = createRecoveryBrowserClient();
        const { data, error: exchangeError } =
          await supabase.auth.exchangeCodeForSession(code);

        if (exchangeError) {
          if (!cancelled) {
            setFailed(true);
            setMessage(
              exchangeError.message ||
                "Unable to complete authentication. Request a new link."
            );
          }
          return;
        }

        const redirectType =
          typeof (data as { redirectType?: string | null } | null)
            ?.redirectType === "string"
            ? ((data as { redirectType?: string | null }).redirectType ?? null)
            : null;

        if (redirectType === "recovery") {
          try {
            sessionStorage.setItem(RECOVERY_SESSION_MARKER_KEY, "1");
          } catch {
            // ignore
          }
          router.replace("/auth/reset");
          return;
        }

        router.replace("/dashboard");
      } catch {
        if (!cancelled) {
          setFailed(true);
          setMessage("Unable to complete authentication.");
        }
      }
    }

    void handleCallback();

    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-black/40 border border-white/10 rounded-xl p-8 space-y-4 shadow-xl text-center">
        <h1 className="text-2xl font-semibold text-white">Auth Callback</h1>
        <p className={`text-sm ${failed ? "text-red-500" : "text-gray-300"}`}>
          {message}
        </p>
        {failed ? (
          <Link
            href="/auth/login"
            className="inline-flex w-full items-center justify-center rounded-md bg-white px-3 py-2 text-sm font-medium text-black hover:bg-gray-200 transition"
          >
            Back to login
          </Link>
        ) : null}
      </div>
    </div>
  );
}
