/**
 * Croatian-order full name splitter for Members Import 1.0.
 * Source column "Prezime i ime" is surname-first.
 *
 * Run tests: npx --yes tsx app/dashboard/members/import/_lib/parse.test.ts
 */

import type { NameParseResult } from "./types";

/**
 * Split a Croatian-order "Prezime i ime" value.
 *
 * Heuristic: last whitespace token → first_name; remaining tokens → last_name.
 * Exactly two tokens is the unambiguous happy path. One token, empty, or
 * three+ tokens are marked ambiguous so callers do not silently invent names.
 */
export function splitCroatianFullName(raw: string): NameParseResult {
  const trimmed = (raw ?? "").trim().replace(/\s+/g, " ");

  if (!trimmed) {
    return {
      firstName: null,
      lastName: null,
      ambiguous: true,
      reason: "empty_name",
      raw: raw ?? "",
    };
  }

  const tokens = trimmed.split(" ");

  if (tokens.length === 1) {
    return {
      firstName: null,
      lastName: tokens[0] ?? null,
      ambiguous: true,
      reason: "single_token",
      raw: trimmed,
    };
  }

  if (tokens.length === 2) {
    return {
      firstName: tokens[1]!,
      lastName: tokens[0]!,
      ambiguous: false,
      raw: trimmed,
    };
  }

  // 3+ tokens: still apply last-token → first_name heuristic, but flag ambiguous.
  const firstName = tokens[tokens.length - 1]!;
  const lastName = tokens.slice(0, -1).join(" ");
  return {
    firstName,
    lastName,
    ambiguous: true,
    reason: "multi_token",
    raw: trimmed,
  };
}
