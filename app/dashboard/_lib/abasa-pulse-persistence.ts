/**
 * Client-safe sessionStorage helpers for Abasa Pulse collapsed preference.
 * Stores ONLY the collapsed boolean — never metrics.
 */

export function collapsedStorageKey(userId: string): string {
  return `abasa-pulse:collapsed:${userId}`;
}

/**
 * Read whether the pulse should start collapsed for this user.
 * Defaults to false (open) when missing, invalid, or storage unavailable.
 */
export function readCollapsedPreference(userId: string): boolean {
  try {
    if (typeof sessionStorage === "undefined") {
      return false;
    }

    const raw = sessionStorage.getItem(collapsedStorageKey(userId));
    if (raw === null) {
      return false;
    }

    return raw === "true";
  } catch {
    // Private mode / blocked storage — treat as open.
    return false;
  }
}

/**
 * Persist collapsed preference for this user. Swallows storage errors safely.
 */
export function writeCollapsedPreference(
  userId: string,
  collapsed: boolean
): void {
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
