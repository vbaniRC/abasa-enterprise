import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import type { Database } from "@/types/supabase";
import {
  RECOVERY_AUTH_COOKIE,
  RECOVERY_AUTH_MAX_AGE_SECONDS,
  buildRecoveryAuthCookieValue,
  isPasswordStrongEnough,
  isRecoveryRedirectType,
  passwordsMatch,
  recoveryCookieMatchesSession,
} from "@/app/auth/reset/_lib/password";

function getRequiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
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

function setRecoveryAuthCookie(userId: string, refreshToken: string) {
  const cookieStore = cookies();
  cookieStore.set({
    name: RECOVERY_AUTH_COOKIE,
    value: buildRecoveryAuthCookieValue(userId, refreshToken),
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

export type ConsumeAuthCodeResult =
  | { ok: true; type: "recovery"; userId: string }
  | { ok: true; type: "session"; userId: string }
  | { ok: false; message: string };

/**
 * Server-side PKCE exchange. Sets an httpOnly recovery cookie only when
 * redirectType === "recovery". Cookie value is the authenticated user id.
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

  const userId = data.session?.user?.id ?? data.user?.id ?? null;
  const refreshToken = data.session?.refresh_token ?? null;
  if (!userId || !refreshToken) {
    clearRecoveryAuthCookie();
    await supabase.auth.signOut();
    return { ok: false, message: "Unable to establish a recovery session." };
  }

  if (isRecoveryRedirectType(redirectType)) {
    setRecoveryAuthCookie(userId, refreshToken);
    return { ok: true, type: "recovery", userId };
  }

  clearRecoveryAuthCookie();
  return { ok: true, type: "session", userId };
}

export type RecoveryStatusResult =
  | { authorized: true; userId: string }
  | { authorized: false; message: string };

/**
 * Confirms httpOnly recovery cookie is bound to the current Auth user and
 * the active recovery session (access-token fingerprint).
 */
export async function getPasswordRecoveryStatus(): Promise<RecoveryStatusResult> {
  const supabase = createAuthServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    clearRecoveryAuthCookie();
    return {
      authorized: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (
    sessionError ||
    !session?.refresh_token ||
    session.user.id !== user.id
  ) {
    clearRecoveryAuthCookie();
    return {
      authorized: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  const cookieValue = readRecoveryAuthCookie();
  if (
    !recoveryCookieMatchesSession(cookieValue, user.id, session.refresh_token)
  ) {
    clearRecoveryAuthCookie();
    return {
      authorized: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  return { authorized: true, userId: user.id };
}

/**
 * After a non-recovery code was consumed on the reset page, drop the session
 * so an unintended login is not left behind.
 */
export async function rejectNonRecoverySession(): Promise<void> {
  clearRecoveryAuthCookie();
  const supabase = createAuthServerClient();
  await supabase.auth.signOut();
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
    return {
      ok: false,
      message: error.message || "Unable to update password.",
    };
  }

  clearRecoveryAuthCookie();
  await supabase.auth.signOut();
  return { ok: true };
}

export async function cancelPasswordRecovery(): Promise<void> {
  clearRecoveryAuthCookie();
  const supabase = createAuthServerClient();
  await supabase.auth.signOut();
}
