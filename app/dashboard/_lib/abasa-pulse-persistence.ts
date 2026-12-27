/**
 * Client-safe sessionStorage helpers for Abasa Pulse collapsed preference.
 * Stores ONLY the collapsed boolean — never metrics.
 */

/** In-memory cache so template remounts keep the last known preference. */
const collapsedPreferenceCache = new Map<string, boolean>();

export function collapsedStorageKey(userId: string): string {
  return `abasa-pulse:collapsed:${userId}`;
}

/** SSR/hydrate-safe seed: never touch sessionStorage or matchMedia here. */
export function ssrCollapsedPreference(): boolean {
  return true;
}

export function getCachedCollapsedPreference(
  userId: string
): boolean | undefined {
  return collapsedPreferenceCache.get(userId);
}

export function setCachedCollapsedPreference(
  userId: string,
  collapsed: boolean
): void {
  collapsedPreferenceCache.set(userId, collapsed);
}

/**
 * Compact ticker is the default Pulse appearance on every viewport.
 * A stored session preference can still reopen the expanded panel.
 */
export function defaultCollapsedPreference(): boolean {
  return true;
}

/**
 * Read whether the pulse should start collapsed for this user.
 * When unset/invalid/unavailable, uses defaultCollapsedPreference().
 */
export function readCollapsedPreference(userId: string): boolean {
  try {
    if (typeof sessionStorage === "undefined") {
      return defaultCollapsedPreference();
    }

    const raw = sessionStorage.getItem(collapsedStorageKey(userId));
    if (raw === null) {
      return defaultCollapsedPreference();
    }

    return raw === "true";
  } catch {
    // Private mode / blocked storage — use viewport default.
    return defaultCollapsedPreference();
  }
}

/**
 * Persist collapsed preference for this user. Swallows storage errors safely.
 */
export function writeCollapsedPreference(
  userId: string,
  collapsed: boolean
): void {
  setCachedCollapsedPreference(userId, collapsed);

  try {
    if (typeof sessionStorage === "undefined") {
      return;
    }

    sessionStorage.setItem(
      collapsedStorageKey(userId),
      collapsed ? "true" : "false"
    );
  } catch {
    // Private mode / blocked storage — ignore.
  }
}
