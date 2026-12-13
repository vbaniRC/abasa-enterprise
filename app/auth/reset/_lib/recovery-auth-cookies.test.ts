import assert from "node:assert/strict";

import {
  SUPABASE_AUTH_COOKIE_CHUNK_SCAN,
  collectSupabaseAuthCookieNames,
  expiredSupabaseAuthCookie,
  isSupabaseAuthCookieName,
  resolveSupabaseAuthStorageKey,
} from "./recovery-auth-cookies";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const PROJECT_URL = "https://abcdefghijklmnop.supabase.co";
const STORAGE_KEY = "sb-abcdefghijklmnop-auth-token";

pass("resolves storage key like supabase-js default", () => {
  assert.equal(resolveSupabaseAuthStorageKey(PROJECT_URL), STORAGE_KEY);
  assert.equal(resolveSupabaseAuthStorageKey(null), null);
  assert.equal(resolveSupabaseAuthStorageKey(""), null);
  assert.equal(resolveSupabaseAuthStorageKey("not-a-url"), null);
});

pass("identifies base and chunked auth cookies only", () => {
  assert.equal(isSupabaseAuthCookieName(STORAGE_KEY, STORAGE_KEY), true);
  assert.equal(isSupabaseAuthCookieName(`${STORAGE_KEY}.0`, STORAGE_KEY), true);
  assert.equal(isSupabaseAuthCookieName(`${STORAGE_KEY}.19`, STORAGE_KEY), true);
  assert.equal(
    isSupabaseAuthCookieName("abasa_pw_recovery", STORAGE_KEY),
    false
  );
  assert.equal(isSupabaseAuthCookieName("session", STORAGE_KEY), false);
  assert.equal(
    isSupabaseAuthCookieName("sb-otherproject-auth-token", STORAGE_KEY),
    false
  );
});

pass("fallback pattern matches sb-*-auth-token when key unknown", () => {
  assert.equal(
    isSupabaseAuthCookieName("sb-xyz-auth-token", null),
    true
  );
  assert.equal(
    isSupabaseAuthCookieName("sb-xyz-auth-token.3", null),
    true
  );
  assert.equal(isSupabaseAuthCookieName("abasa_pw_recovery", null), false);
});

pass("collect includes proactive chunks even when request has none", () => {
  const names = collectSupabaseAuthCookieNames({
    storageKey: STORAGE_KEY,
    existingNames: [],
  });
  assert.ok(names.includes(STORAGE_KEY));
  assert.ok(names.includes(`${STORAGE_KEY}.0`));
  assert.ok(names.includes(`${STORAGE_KEY}.${SUPABASE_AUTH_COOKIE_CHUNK_SCAN - 1}`));
  assert.equal(
    names.filter((n) => n.startsWith(`${STORAGE_KEY}.`)).length,
    SUPABASE_AUTH_COOKIE_CHUNK_SCAN
  );
});

pass("collect merges request-visible chunks and ignores unrelated cookies", () => {
  const names = collectSupabaseAuthCookieNames({
    storageKey: STORAGE_KEY,
    existingNames: [
      `${STORAGE_KEY}.0`,
      `${STORAGE_KEY}.1`,
      "abasa_pw_recovery",
      "other_app_cookie",
      "sb-unrelated-auth-token",
    ],
  });
  assert.ok(names.includes(`${STORAGE_KEY}.0`));
  assert.ok(names.includes(`${STORAGE_KEY}.1`));
  assert.ok(names.includes(STORAGE_KEY));
  assert.ok(!names.includes("abasa_pw_recovery"));
  assert.ok(!names.includes("other_app_cookie"));
  assert.ok(!names.includes("sb-unrelated-auth-token"));
});

pass("expired cookie attributes match SSR path/sameSite and clear the browser", () => {
  const cookie = expiredSupabaseAuthCookie(`${STORAGE_KEY}.2`);
  assert.deepEqual(cookie, {
    name: `${STORAGE_KEY}.2`,
    value: "",
    path: "/",
    sameSite: "lax",
    maxAge: 0,
  });
});

/**
 * Simulate a Next cookie jar where exchangeCodeForSession wrote chunked
 * Set-Cookie values that are not yet visible on the incoming request getAll().
 * Containment must still emit expiry for those names on the response.
 */
pass("response cookie output expires chunked session after successful signOut path", () => {
  // Incoming request has no auth cookies yet (fresh PKCE hop).
  const requestNames: string[] = [];
  // Same response already queued session chunks from exchange (not on getAll).
  const responseWrites: Array<{ name: string; value: string; maxAge?: number }> =
    [
      { name: `${STORAGE_KEY}.0`, value: "chunk-a" },
      { name: `${STORAGE_KEY}.1`, value: "chunk-b" },
    ];

  const toExpire = collectSupabaseAuthCookieNames({
    storageKey: STORAGE_KEY,
    existingNames: requestNames,
  });

  for (const name of toExpire) {
    responseWrites.push(expiredSupabaseAuthCookie(name));
  }

  const finalByName = new Map<string, { value: string; maxAge?: number }>();
  for (const write of responseWrites) {
    finalByName.set(write.name, write);
  }

  assert.equal(finalByName.get(`${STORAGE_KEY}.0`)?.value, "");
  assert.equal(finalByName.get(`${STORAGE_KEY}.0`)?.maxAge, 0);
  assert.equal(finalByName.get(`${STORAGE_KEY}.1`)?.value, "");
  assert.equal(finalByName.get(`${STORAGE_KEY}.1`)?.maxAge, 0);
  assert.equal(finalByName.get(STORAGE_KEY)?.value, "");
  assert.equal(finalByName.get(STORAGE_KEY)?.maxAge, 0);
});

pass("failed signOut path still expires request-visible and proactive chunks", () => {
  const requestNames = [STORAGE_KEY, `${STORAGE_KEY}.0`];
  const names = collectSupabaseAuthCookieNames({
    storageKey: STORAGE_KEY,
    existingNames: requestNames,
  });
  const expired = names.map(expiredSupabaseAuthCookie);
  assert.ok(expired.every((c) => c.value === "" && c.maxAge === 0));
  assert.ok(expired.some((c) => c.name === STORAGE_KEY));
  assert.ok(expired.some((c) => c.name === `${STORAGE_KEY}.0`));
  assert.ok(expired.some((c) => c.name === `${STORAGE_KEY}.5`));
});

pass("missing auth cookies still produces proactive expiry list (no throw)", () => {
  const names = collectSupabaseAuthCookieNames({
    storageKey: STORAGE_KEY,
    existingNames: ["theme", "csrf"],
  });
  assert.ok(names.length > 0);
  assert.ok(!names.includes("theme"));
  assert.ok(!names.includes("csrf"));
});

pass("null storage key only expires pattern-matched existing names", () => {
  const names = collectSupabaseAuthCookieNames({
    storageKey: null,
    existingNames: [
      "sb-fallback-auth-token",
      "sb-fallback-auth-token.0",
      "abasa_pw_recovery",
    ],
  });
  assert.deepEqual(names.sort(), [
    "sb-fallback-auth-token",
    "sb-fallback-auth-token.0",
  ]);
});

console.log("Recovery auth cookie containment tests complete.");
