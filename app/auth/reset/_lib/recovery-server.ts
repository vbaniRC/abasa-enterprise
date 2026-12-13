import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import type { Database } from "@/types/supabase";
import {
  RECOVERY_AUTH_COOKIE,
  RECOVERY_AUTH_MAX_AGE_SECONDS,
  isPasswordStrongEnough,
  isRecoveryRedirectType,
  passwordsMatch,
} from "@/app/auth/reset/_lib/password";
import {
  createRecoveryGrant,
  resolveRecoverySigningSecret,
  verifyRecoveryGrant,
} from "@/app/auth/reset/_lib/recovery-grant";

function getRequiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

function getRecoverySigningSecretOrNull(): string | null {
  const resolved = resolveRecoverySigningSecret(
    process.env.ABASA_RECOVERY_SIGNING_SECRET
  );
  return resolved.ok ? resolved.secret : null;
}

function createAuthServerClient() {
  const cookieStore = cookies();

  return createServerClient<Database>(
    getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL"),
    getRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      cookies: {
        get(name) {
          return cookieStore.get(name)?.value;
        },
        set(name, value, options) {
          try {
            cookieStore.set({ name, value, ...options });
          } catch {
            // Ignored when called from a Server Component context.
          }
        },
        remove(name, options) {
          try {
            cookieStore.set({ name, value: "", ...options, maxAge: 0 });
          } catch {
            // Ignored when called from a Server Component context.
          }
        },
      },
    }
  );
}

function setRecoveryAuthCookie(signedGrant: string) {
  const cookieStore = cookies();
  cookieStore.set({
    name: RECOVERY_AUTH_COOKIE,
    value: signedGrant,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: RECOVERY_AUTH_MAX_AGE_SECONDS,
  });
}

export function clearRecoveryAuthCookie() {
  const cookieStore = cookies();
  cookieStore.set({
    name: RECOVERY_AUTH_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

function readRecoveryAuthCookie() {
  return cookies().get(RECOVERY_AUTH_COOKIE)?.value ?? null;
}

async function safeSignOut(
  supabase: ReturnType<typeof createAuthServerClient>
) {
  try {
    await supabase.auth.signOut();
  } catch {
    // Best-effort session cleanup.
  }
}

/**
 * Resolve authenticated user id + verified JWT session_id.
 * Uses getUser() then getClaims() (SDK validates JWT / falls back to getUser).
 */
async function getVerifiedUserAndSessionId(
  supabase: ReturnType<typeof createAuthServerClient>
): Promise<
  | { ok: true; userId: string; sessionId: string }
  | { ok: false; message: string }
> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      ok: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const sessionId =
    typeof claimsData?.claims?.session_id === "string"
      ? claimsData.claims.session_id
      : null;
  const subject =
    typeof claimsData?.claims?.sub === "string" ? claimsData.claims.sub : null;

  if (claimsError || !sessionId || !subject || subject !== user.id) {
    return {
      ok: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  return { ok: true, userId: user.id, sessionId };
}

export type ConsumeAuthCodeResult =
  | { ok: true; type: "recovery"; userId: string }
  | { ok: true; type: "session"; userId: string }
  | { ok: false; message: string };

/**
 * Server-side PKCE exchange. Sets an httpOnly HMAC-signed recovery grant only
 * when redirectType === "recovery" and a verified session_id is available.
 *
 * Non-recovery exchanges (e.g. OAuth callback) do not require the recovery
 * signing secret and must still redeem the auth code.
 */
export async function consumeAuthCode(
  code: string
): Promise<ConsumeAuthCodeResult> {
  if (!code || typeof code !== "string") {
    return { ok: false, message: "Missing recovery code." };
  }

  const supabase = createAuthServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    clearRecoveryAuthCookie();
    return {
      ok: false,
      message:
        error.message ||
        "This password recovery link is invalid or has already been used.",
    };
  }

  const redirectType =
    typeof (data as { redirectType?: string | null } | null)?.redirectType ===
    "string"
      ? ((data as { redirectType?: string | null }).redirectType ?? null)
      : null;

  const identity = await getVerifiedUserAndSessionId(supabase);
  if (identity.ok === false) {
    clearRecoveryAuthCookie();
    await safeSignOut(supabase);
    return { ok: false, message: identity.message };
  }

  if (isRecoveryRedirectType(redirectType)) {
    const signingSecret = getRecoverySigningSecretOrNull();
    if (!signingSecret) {
      clearRecoveryAuthCookie();
      await safeSignOut(supabase);
      return {
        ok: false,
        message:
          "Password recovery is temporarily unavailable. Contact support.",
      };
    }

    const grant = createRecoveryGrant({
      userId: identity.userId,
      sessionId: identity.sessionId,
      secret: signingSecret,
      ttlSeconds: RECOVERY_AUTH_MAX_AGE_SECONDS,
    });
    setRecoveryAuthCookie(grant);
    return { ok: true, type: "recovery", userId: identity.userId };
  }

  clearRecoveryAuthCookie();
  return { ok: true, type: "session", userId: identity.userId };
}

export type RecoveryStatusResult =
  | { authorized: true; userId: string }
  | { authorized: false; message: string };

/**
 * Confirms the httpOnly cookie holds a valid HMAC recovery grant for the
 * current authenticated user and verified session_id.
 *
 * Failed password updates intentionally keep a still-valid grant so the user
 * can retry within the grant TTL without requesting a new email. Success,
 * cancel, logout, login, expiry, and validation failure clear the cookie.
 *
 * When a recovery cookie is present but no longer valid, the Supabase session
 * is signed out so an abandoned recovery link does not remain a full login.
 *
 * Signing + expiry + session binding are not single-use replay protection.
 */
export async function getPasswordRecoveryStatus(): Promise<RecoveryStatusResult> {
  const cookieValue = readRecoveryAuthCookie();
  const signingSecret = getRecoverySigningSecretOrNull();

  if (!signingSecret) {
    clearRecoveryAuthCookie();
    if (cookieValue) {
      const supabase = createAuthServerClient();
      await safeSignOut(supabase);
    }
    return {
      authorized: false,
      message: "Password recovery is temporarily unavailable. Contact support.",
    };
  }

  const supabase = createAuthServerClient();
  const identity = await getVerifiedUserAndSessionId(supabase);
  if (identity.ok === false) {
    clearRecoveryAuthCookie();
    if (cookieValue) {
      await safeSignOut(supabase);
    }
    return { authorized: false, message: identity.message };
  }

  if (!cookieValue) {
    return {
      authorized: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  const verified = verifyRecoveryGrant({
    token: cookieValue,
    secret: signingSecret,
    userId: identity.userId,
    sessionId: identity.sessionId,
  });

  if (verified.ok === false) {
    clearRecoveryAuthCookie();
    // End leftover recovery session when the grant is no longer valid.
    await safeSignOut(supabase);
    return {
      authorized: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  return { authorized: true, userId: identity.userId };
}

/**
 * After a non-recovery code was consumed on the reset page, drop the session
 * so an unintended login is not left behind.
 */
export async function rejectNonRecoverySession(): Promise<void> {
  clearRecoveryAuthCookie();
  const supabase = createAuthServerClient();
  await safeSignOut(supabase);
}

export type UpdatePasswordResult =
  | { ok: true }
  | { ok: false; message: string };

export async function updatePasswordWithRecovery(input: {
  password: string;
  confirmPassword: string;
}): Promise<UpdatePasswordResult> {
  if (!passwordsMatch(input.password, input.confirmPassword)) {
    return { ok: false, message: "Passwords do not match." };
  }

  if (!isPasswordStrongEnough(input.password)) {
    return {
      ok: false,
      message: "Choose a stronger password that meets every requirement.",
    };
  }

  const status = await getPasswordRecoveryStatus();
  if (status.authorized === false) {
    return { ok: false, message: status.message };
  }

  const supabase = createAuthServerClient();
  const { error } = await supabase.auth.updateUser({
    password: input.password,
  });

  if (error) {
    // Keep a still-valid grant so the user can retry within TTL.
    return {
      ok: false,
      message: error.message || "Unable to update password.",
    };
  }

  clearRecoveryAuthCookie();
  // Password already changed — never surface sign-out failures as update failure.
  await safeSignOut(supabase);
  return { ok: true };
}

export async function cancelPasswordRecovery(): Promise<void> {
  clearRecoveryAuthCookie();
  const supabase = createAuthServerClient();
  await safeSignOut(supabase);
}
