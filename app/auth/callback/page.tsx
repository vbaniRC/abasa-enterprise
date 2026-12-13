"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { consumeAuthCode } from "@/app/auth/reset/actions";

/**
 * Minimal auth callback for PKCE redirects.
 * Exchanges the code once on the server. Recovery hops continue to /auth/reset
 * with an httpOnly recovery cookie; other sessions go to the dashboard.
 */
export default function CallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Processing authentication…");
  const [failed, setFailed] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;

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

        const result = await consumeAuthCode(code);

        if (result.ok === false) {
          if (!cancelled) {
            setFailed(true);
            setMessage(result.message);
          }
          return;
        }

        if (result.type === "recovery") {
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
