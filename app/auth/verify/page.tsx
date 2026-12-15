"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { createClient } from "@/utils/supabase/client";
import { bootstrapSignupVerify } from "@/app/auth/verify/_lib/verify-bootstrap";
import { resolveSignupVerifySuccessPath } from "@/app/auth/verify/_lib/verify-signup";

export default function VerifyPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState("");
  const [showResend, setShowResend] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function checkVerification() {
      // Bootstrap strips auth query params before creating any browser client.
      const result = await bootstrapSignupVerify();
      if (cancelled) return;

      if (result.redirectToSuccess) {
        router.replace(resolveSignupVerifySuccessPath());
        return;
      }

      setError(result.status === "error" ? result.message : "");
      setShowResend(result.showResend);
      setLoading(false);
    }

    void checkVerification();

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function resendEmail() {
    setError("");
    setResent(false);

    // Create the browser client only after bootstrap has cleared auth params
    // so detectSessionInUrl cannot race a one-time PKCE code.
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      setError("No user session found. Sign up again to receive a new link.");
      return;
    }

    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: user.email,
      options: {
        emailRedirectTo: `${location.origin}/auth/verify`,
      },
    });

    if (resendError) {
      setError(resendError.message);
      return;
    }

    setResent(false);
    setTimeout(() => setResent(true), 10);
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-black/40 border border-white/10 rounded-xl p-8 space-y-6 shadow-xl text-center">
        <h1 className="text-2xl font-semibold text-white">Verify your email</h1>

        {loading ? (
          <p className="text-gray-400">Checking verification status…</p>
        ) : (
          <>
            <p className="text-gray-300">
              We’ve sent a verification link to your email.
            </p>

            <p className="text-gray-500 text-sm">
              Click the link in the email to activate your account.
            </p>

            {error && <p className="text-red-500 text-sm shake">{error}</p>}

            {resent && (
              <p className="text-green-500 text-sm email-sent">
                Verification email sent.
              </p>
            )}

            {showResend ? (
              <button
                onClick={resendEmail}
                className="w-full bg-white/10 border border-white/10 text-white py-2 rounded-md text-sm hover:bg-white/20 transition"
              >
                Resend verification email
              </button>
            ) : null}

            {error ? (
              <Link
                href="/auth/login"
                className="inline-flex w-full items-center justify-center rounded-md bg-white px-3 py-2 text-sm font-medium text-black hover:bg-gray-200 transition"
              >
                Back to login
              </Link>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
