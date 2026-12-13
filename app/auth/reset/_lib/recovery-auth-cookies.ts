/**
 * Supabase SSR (@supabase/ssr 0.3.0) auth cookie helpers for recovery containment.
 *
 * Storage key matches supabase-js default:
 *   `sb-${hostname.firstLabel}-auth-token`
 *
 * Values that exceed the SSR chunk size are stored as `${key}.0`, `${key}.1`, …
 * `deleteChunks` only removes cookies that `get` can already see on the request,
 * so containment must also expire the known base key and chunk indices that may
 * only exist as Set-Cookie values written earlier in the same response.
 */

/** Matches @supabase/ssr createChunks / deleteChunks iteration needs. */
export const SUPABASE_AUTH_COOKIE_CHUNK_SCAN = 20;

/**
 * Derive the default Supabase auth storage key from the project URL.
 * Same formula as `@supabase/supabase-js` (`sb-${ref}-auth-token`).
 */
export function resolveSupabaseAuthStorageKey(
  supabaseUrl: string | undefined | null
): string | null {
  if (!supabaseUrl || typeof supabaseUrl !== "string") {
    return null;
  }

  try {
    const hostname = new URL(supabaseUrl).hostname;
    const projectRef = hostname.split(".")[0];
    if (!projectRef) {
      return null;
    }
    return `sb-${projectRef}-auth-token`;
  } catch {
    return null;
  }
}

/**
 * True when `name` is the project auth storage cookie or one of its chunks.
 * Falls back to the standard `sb-*-auth-token(.N)?` pattern when storageKey
 * cannot be resolved (misconfigured URL).
 */
export function isSupabaseAuthCookieName(
  name: string,
  storageKey: string | null
): boolean {
  if (storageKey) {
    return name === storageKey || name.startsWith(`${storageKey}.`);
  }
  return /^sb-[^-]+-auth-token(\.\d+)?$/.test(name);
}

/**
 * Collect every auth cookie name that must be expired for local containment.
 *
 * Includes:
 * - Matching names already present on the request (incl. unexpected chunks)
 * - The resolved base storage key (even if not on the request yet)
 * - Proactive chunk indices `.0` … `.N` for the resolved key
 *
 * Does not include unrelated application cookies.
 */
export function collectSupabaseAuthCookieNames(input: {
  storageKey: string | null;
  existingNames: string[];
}): string[] {
  const names = new Set<string>();

  for (const name of input.existingNames) {
    if (isSupabaseAuthCookieName(name, input.storageKey)) {
      names.add(name);
    }
  }

  if (input.storageKey) {
    names.add(input.storageKey);
    for (let i = 0; i < SUPABASE_AUTH_COOKIE_CHUNK_SCAN; i += 1) {
      names.add(`${input.storageKey}.${i}`);
    }
  }

  return Array.from(names);
}

/** Cookie attributes aligned with @supabase/ssr DEFAULT_COOKIE_OPTIONS. */
export function expiredSupabaseAuthCookie(name: string): {
  name: string;
  value: string;
  path: string;
  sameSite: "lax";
  maxAge: number;
} {
  return {
    name,
    value: "",
    path: "/",
    sameSite: "lax",
    maxAge: 0,
  };
}
