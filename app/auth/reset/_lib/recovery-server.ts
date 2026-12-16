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
  collectSupabaseAuthCookieNames,
  expiredSupabaseAuthCookie,
  resolveSupabaseAuthStorageKey,
} from "@/app/auth/reset/_lib/recovery-auth-cookies";
import {
  createRecoveryGrant,
  grantMatchesCurrentSession,
  inspectSignedRecoveryGrant,
  resolveRecoverySigningSecret,
  verifyRecoveryGrant,
} from "@/app/auth/reset/_lib/recovery-grant";
import {
  RECOVERY_VERIFY_OTP_TYPE,
  mapRecoveryVerifyOtpError,
} from "@/app/auth/reset/_lib/recovery-token";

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

/**
 * Local-scope sign-out only. Returns false when Supabase reports an error.
 * Never uses global scope (avoids revoking unrelated sessions).
 */
async function signOutLocal(
  supabase: ReturnType<typeof createAuthServerClient>
): Promise<boolean> {
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Expire local Supabase SSR auth cookies (base key + chunks).
 *
 * Always runs after local signOut for containment: a successful signOut can
 * still leave Set-Cookie values from the same request (e.g. PKCE exchange) or
 * chunked `sb-*-auth-token.N` names that deleteChunks never saw via get().
 * Does not revoke sessions on other browsers/devices.
 */
function clearSupabaseAuthCookies() {
  const cookieStore = cookies();
  const storageKey = resolveSupabaseAuthStorageKey(
    process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  const existingNames = cookieStore.getAll().map((cookie) => cookie.name);
  const names = collectSupabaseAuthCookieNames({
    storageKey,
    existingNames,
  });

  for (const name of names) {
    try {
      cookieStore.set({
        ...expiredSupabaseAuthCookie(name),
        secure: process.env.NODE_ENV === "production",
      });
    } catch {
      // Best-effort cookie purge (Server Component contexts may throw).
    }
  }
}

/**
 * End the local recovery session and clear the grant cookie.
 * Always purge auth cookies after local signOut (success or failure) so
 * clearing the grant cannot leave a usable Dashboard login behind.
 * Local scope only — does not revoke other devices.
 */
async function endRecoverySessionWithContainment(
  supabase: ReturnType<typeof createAuthServerClient>
): Promise<void> {
  await signOutLocal(supabase);
  clearSupabaseAuthCookies();
  clearRecoveryAuthCookie();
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
    await endRecoverySessionWithContainment(supabase);
    return { ok: false, message: identity.message };
  }

  if (isRecoveryRedirectType(redirectType)) {
    const signingSecret = getRecoverySigningSecretOrNull();
    if (!signingSecret) {
      await endRecoverySessionWithContainment(supabase);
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

export type ConsumeRecoveryTokenHashResult =
  | { ok: true; type: "recovery"; userId: string }
  | { ok: false; message: string };

/**
 * Server-side branded recovery verification.
 *
 * Calls verifyOtp with a hard-coded type=recovery (never trusts client type
 * beyond the bootstrap allowlist). On success, mints the same httpOnly HMAC
 * recovery grant used by the PKCE path so password update stays gated.
 *
 * Client verifyOtp does not expose redirectType; recovery proof is the
 * server-requested OTP type + verified session_id binding.
 */
/**
 * On branded-verify failure before a grant is minted:
 * - If a recovery grant was already present, end that recovery session with
 *   full containment (do not leave an ungated recovery login).
 * - If no prior grant, leave cookies alone. Clearing `abasa_pw_recovery` here
 *   can race with a concurrent successful verify that just minted the grant;
 *   ordinary logins must also stay intact.
 */
async function containExistingRecoveryGrant(
  supabase: ReturnType<typeof createAuthServerClient>,
  hadRecoveryGrant: boolean
): Promise<void> {
  if (!hadRecoveryGrant) {
    return;
  }
  await endRecoverySessionWithContainment(supabase);
}

export async function consumeRecoveryTokenHash(
  tokenHash: string
): Promise<ConsumeRecoveryTokenHashResult> {
  if (!tokenHash || typeof tokenHash !== "string") {
    return {
      ok: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
    };
  }

  const supabase = createAuthServerClient();
  const hadRecoveryGrant = Boolean(readRecoveryAuthCookie());
  const signingSecret = getRecoverySigningSecretOrNull();
  if (!signingSecret) {
    // Mirror getPasswordRecoveryStatus: only tear down when a grant was present.
    await containExistingRecoveryGrant(supabase, hadRecoveryGrant);
    return {
      ok: false,
      message:
        "Password recovery is temporarily unavailable. Contact support.",
    };
  }

  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: RECOVERY_VERIFY_OTP_TYPE,
  });

  if (error || !data?.session || !data?.user) {
    // Prior grant → contain. No prior grant → do not touch cookies (avoids
    // wiping a concurrently minted grant and avoids signing out ordinary logins).
    await containExistingRecoveryGrant(supabase, hadRecoveryGrant);
    return {
      ok: false,
      message: mapRecoveryVerifyOtpError(error?.message),
    };
  }

  const identity = await getVerifiedUserAndSessionId(supabase);
  if (identity.ok === false) {
    await endRecoverySessionWithContainment(supabase);
    return { ok: false, message: identity.message };
  }

  if (identity.userId !== data.user.id) {
    await endRecoverySessionWithContainment(supabase);
    return {
      ok: false,
      message:
        "This password recovery link is invalid or has expired. Request a new reset email from the login page.",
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

export type RecoveryStatusResult =
  | { authorized: true; userId: string }
  | { authorized: false; message: string };

/**
 * Confirms the httpOnly cookie holds a valid HMAC recovery grant for the
 * current authenticated user and verified session_id.
 *
 * Failed password updates intentionally keep a still-valid grant so the user
 * can retry within the grant TTL without requesting a new email.
 *
 * Invalid grants:
 * - Matching expired/abandoned recovery for this session → local sign-out,
 *   then clear cookie (keep cookie if sign-out fails for middleware containment).
 * - Mismatched / forged grant → clear cookie only (do not revoke current session).
 *
 * Signing + expiry + session binding are not single-use replay protection.
 */
export async function getPasswordRecoveryStatus(): Promise<RecoveryStatusResult> {
  const cookieValue = readRecoveryAuthCookie();
  const signingSecret = getRecoverySigningSecretOrNull();
  const unauthorizedMessage =
    "This password recovery link is invalid or has expired. Request a new reset email from the login page.";

  if (!signingSecret) {
    if (cookieValue) {
      const supabase = createAuthServerClient();
      await endRecoverySessionWithContainment(supabase);
    }
    return {
      authorized: false,
      message: "Password recovery is temporarily unavailable. Contact support.",
    };
  }

  const supabase = createAuthServerClient();
  const identity = await getVerifiedUserAndSessionId(supabase);
  if (identity.ok === false) {
    if (cookieValue) {
      // Cookie present but claims/session_id unavailable — end local session
      // so clearing the grant cannot leave a usable recovery login behind.
      await endRecoverySessionWithContainment(supabase);
    }
    return { authorized: false, message: identity.message };
  }

  if (!cookieValue) {
    return { authorized: false, message: unauthorizedMessage };
  }

  const verified = verifyRecoveryGrant({
    token: cookieValue,
    secret: signingSecret,
    userId: identity.userId,
    sessionId: identity.sessionId,
  });

  if (verified.ok === true) {
    return { authorized: true, userId: identity.userId };
  }

  const inspected = inspectSignedRecoveryGrant({
    token: cookieValue,
    secret: signingSecret,
  });

  if (
    inspected.ok === true &&
    grantMatchesCurrentSession(
      inspected.payload,
      identity.userId,
      identity.sessionId
    )
  ) {
    // Expired/abandoned grant for this recovery session — end local session.
    await endRecoverySessionWithContainment(supabase);
    return { authorized: false, message: unauthorizedMessage };
  }

  // Forged or other-session grant: drop cookie only; do not sign out.
  clearRecoveryAuthCookie();
  return { authorized: false, message: unauthorizedMessage };
}

/**
 * After a non-recovery code was consumed on the reset page, drop the session
 * so an unintended login is not left behind.
 */
export async function rejectNonRecoverySession(): Promise<void> {
  const supabase = createAuthServerClient();
  await endRecoverySessionWithContainment(supabase);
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
  // Always purge local auth cookies so a lingering SSR session cannot open Dashboard.
  await signOutLocal(supabase);
  clearSupabaseAuthCookies();
  return { ok: true };
}

export async function cancelPasswordRecovery(): Promise<void> {
  const supabase = createAuthServerClient();
  await endRecoverySessionWithContainment(supabase);
}
