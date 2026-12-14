/**
 * Members 2.0 search helpers for PostgREST `.or()` / `.and()` filter strings.
 *
 * Run tests: npx --yes tsx app/dashboard/members/_lib/member-search.test.ts
 */

/** Split a free-text search into whitespace-separated tokens (trimmed). */
export function normalizeSearchTokens(search: string): string[] {
  return search.trim().split(/\s+/).filter(Boolean);
}

/**
 * Escape LIKE wildcards and backslashes so user input cannot inject `%` / `_`
 * patterns into `ilike` filters.
 */
export function escapeIlikePatternLiteral(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
}

/**
 * Build a double-quoted `ilike` contains value for PostgREST filter strings.
 * Quoting keeps commas, parentheses, and periods from breaking `.or()` parsing.
 */
export function toQuotedIlikeContains(raw: string): string {
  const literal = escapeIlikePatternLiteral(raw);
  const quoted = literal.replace(/"/g, '""');
  return `"%${quoted}%"`;
}

/**
 * Build the filter string passed to Supabase `.or(...)`.
 *
 * - Empty / whitespace-only → `null` (caller skips the filter)
 * - Single token → first_name OR last_name OR email OR phone (partial, case-insensitive)
 * - Multi-token → first_name ≈ first token AND last_name ≈ remaining tokens joined
 */
export function buildMembersSearchOrFilter(search: string): string | null {
  const tokens = normalizeSearchTokens(search);
  if (tokens.length === 0) {
    return null;
  }

  if (tokens.length === 1) {
    const pattern = toQuotedIlikeContains(tokens[0]);
    return [
      `first_name.ilike.${pattern}`,
      `last_name.ilike.${pattern}`,
      `email.ilike.${pattern}`,
      `phone.ilike.${pattern}`,
    ].join(",");
  }

  const firstPattern = toQuotedIlikeContains(tokens[0]);
  const lastPattern = toQuotedIlikeContains(tokens.slice(1).join(" "));
  return `and(first_name.ilike.${firstPattern},last_name.ilike.${lastPattern})`;
}
