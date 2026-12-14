/**
 * Run: npx --yes tsx app/dashboard/members/_lib/member-search.test.ts
 */
import assert from "node:assert/strict";

import {
  buildMembersSearchOrFilter,
  escapeIlikePatternLiteral,
  escapePostgrestQuotedValue,
  normalizeSearchTokens,
  toQuotedIlikeContains,
} from "./member-search";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("normalizeSearchTokens trims and splits on whitespace", () => {
  assert.deepEqual(normalizeSearchTokens("  Ana   Mari  "), ["Ana", "Mari"]);
  assert.deepEqual(normalizeSearchTokens(""), []);
  assert.deepEqual(normalizeSearchTokens("   "), []);
  assert.deepEqual(normalizeSearchTokens("Ana"), ["Ana"]);
});

pass("escapeIlikePatternLiteral escapes LIKE wildcards and backslashes", () => {
  assert.equal(escapeIlikePatternLiteral("100%"), "100\\%");
  assert.equal(escapeIlikePatternLiteral("a_b"), "a\\_b");
  assert.equal(escapeIlikePatternLiteral("a\\b"), "a\\\\b");
});

pass("escapePostgrestQuotedValue uses backslash escapes not CSV doubling", () => {
  assert.equal(escapePostgrestQuotedValue('a"b'), 'a\\"b');
  assert.equal(escapePostgrestQuotedValue("a\\b"), "a\\\\b");
  assert.equal(escapePostgrestQuotedValue('a\\"b'), 'a\\\\\\"b');
});

pass("toQuotedIlikeContains wraps and escapes quotes and specials", () => {
  assert.equal(toQuotedIlikeContains("Ana"), `"%Ana%"`);
  // PostgREST quoted values escape " as \", not "".
  assert.equal(toQuotedIlikeContains('Jo"hn'), `"%Jo\\"hn%"`);
  assert.equal(toQuotedIlikeContains("Ana,Mari"), `"%Ana,Mari%"`);
  // LIKE \% then PostgREST doubles the backslash → \\%
  assert.equal(toQuotedIlikeContains("50%"), `"%50\\\\%%"`);
  assert.equal(toQuotedIlikeContains("a\\b"), `"%a\\\\\\\\b%"`);
});

pass("single token ORs across name, email, and phone", () => {
  const filter = buildMembersSearchOrFilter("  Ana  ");
  assert.equal(
    filter,
    `first_name.ilike."%Ana%",last_name.ilike."%Ana%",email.ilike."%Ana%",phone.ilike."%Ana%"`
  );
});

pass("multi-token ANDs first token to first_name and rest to last_name", () => {
  const filter = buildMembersSearchOrFilter("Ana Mari");
  assert.equal(
    filter,
    `and(first_name.ilike."%Ana%",last_name.ilike."%Mari%")`
  );

  const three = buildMembersSearchOrFilter("  Ana  Mari ć  ");
  assert.equal(
    three,
    `and(first_name.ilike."%Ana%",last_name.ilike."%Mari ć%")`
  );
});

pass("empty search returns null", () => {
  assert.equal(buildMembersSearchOrFilter(""), null);
  assert.equal(buildMembersSearchOrFilter("   "), null);
});

pass("comma and percent in search cannot break PostgREST or() syntax", () => {
  const filter = buildMembersSearchOrFilter("foo,bar%");
  assert.ok(filter);
  // Quoted value keeps the comma; user `%` is LIKE-escaped then quote-escaped.
  assert.equal(
    filter,
    `first_name.ilike."%foo,bar\\\\%%",last_name.ilike."%foo,bar\\\\%%",email.ilike."%foo,bar\\\\%%",phone.ilike."%foo,bar\\\\%%"`
  );
});

pass("embedded quote in search uses PostgREST backslash escape", () => {
  const filter = buildMembersSearchOrFilter('O"Brien');
  assert.equal(
    filter,
    `first_name.ilike."%O\\"Brien%",last_name.ilike."%O\\"Brien%",email.ilike."%O\\"Brien%",phone.ilike."%O\\"Brien%"`
  );
});

console.log("All member-search tests passed.");
