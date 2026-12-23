import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Contract: public.members / public.parents / public.members_parents must not
 * regain permissive authenticated USING (true) / WITH CHECK (true) policies
 * in schema.sql or supabase/migrations.
 *
 * Production: RLS on, FORCE RLS off, zero policies; access via service_role +
 * app club checks. See docs/security/members-parents-rls-zero-policy.md.
 *
 * CI may quarantine supabase/migrations → supabase/migrations.repo before the
 * isolated DB suite. Prefer scanning migrations.repo when present so the full
 * history is still covered.
 */

const FORBIDDEN_TABLES = new Set([
  "members",
  "parents",
  "members_parents",
  "parent_identities",
  "parent_relationship_rules",
  "parent_relationship_audit",
  "parent_import_batches",
]);

const schema = readFileSync(resolve("schema.sql"), "utf8");

function loadMigrationSources(): { name: string; sql: string }[] {
  const dirs = ["supabase/migrations.repo", "supabase/migrations"]
    .map((rel) => resolve(rel))
    .filter((dir) => existsSync(dir));

  assert.ok(
    dirs.length > 0,
    "expected supabase/migrations or supabase/migrations.repo"
  );

  const byName = new Map<string, string>();
  for (const dir of dirs) {
    for (const name of readdirSync(dir).filter((entry) => entry.endsWith(".sql"))) {
      // Prefer the first directory that has the file (migrations.repo first).
      if (!byName.has(name)) {
        byName.set(name, readFileSync(resolve(dir, name), "utf8"));
      }
    }
  }

  return Array.from(byName.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, sql]) => ({ name, sql }));
}

const migrations = loadMigrationSources();

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

/** Strip SQL comments so historical notes do not trip the scanner. */
function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*--[^\n]*$/gm, "");
}

/**
 * Collect create-policy statements that target a forbidden table and use
 * USING (true) or WITH CHECK (true).
 */
function findPermissivePolicies(
  sql: string
): { table: string; excerpt: string }[] {
  const body = stripSqlComments(sql);
  const re =
    /create\s+policy\s+(?:"[^"]+"|[^\s]+)\s+on\s+public\.([a-z0-9_]+)\b[\s\S]*?;/gi;
  const hits: { table: string; excerpt: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null) {
    const table = match[1];
    if (!FORBIDDEN_TABLES.has(table)) continue;
    const stmt = match[0];
    if (
      /using\s*\(\s*true\s*\)/i.test(stmt) ||
      /with\s+check\s*\(\s*true\s*\)/i.test(stmt)
    ) {
      hits.push({
        table,
        excerpt: stmt.replace(/\s+/g, " ").slice(0, 160),
      });
    }
  }
  return hits;
}

pass("schema.sql documents zero-policy intent for members/parents", () => {
  assert.match(schema, /intentionally ZERO policies/i);
  assert.match(schema, /public\.members/);
  assert.match(schema, /public\.parents/);
  assert.match(schema, /public\.members_parents/);
  assert.match(schema, /service_role/);
});

pass("schema.sql has no USING (true) policies on members/parents tables", () => {
  const hits = findPermissivePolicies(schema);
  assert.deepEqual(
    hits,
    [],
    `forbidden permissive policies in schema.sql: ${JSON.stringify(hits)}`
  );
});

pass(
  "schema.sql does not recreate authenticated read/write parents or members_parents policies",
  () => {
    assert.doesNotMatch(
      stripSqlComments(schema),
      /create\s+policy\s+"authenticated read parents"/i
    );
    assert.doesNotMatch(
      stripSqlComments(schema),
      /create\s+policy\s+"authenticated write parents"/i
    );
    assert.doesNotMatch(
      stripSqlComments(schema),
      /create\s+policy\s+"authenticated read members_parents"/i
    );
    assert.doesNotMatch(
      stripSqlComments(schema),
      /create\s+policy\s+"authenticated write members_parents"/i
    );
    assert.doesNotMatch(
      stripSqlComments(schema),
      /create\s+policy\s+"authenticated read members"/i
    );
    assert.doesNotMatch(
      stripSqlComments(schema),
      /create\s+policy\s+"authenticated write members"/i
    );
  }
);

pass(
  "migrations do not create USING (true) policies on members/parents tables",
  () => {
    const allHits: { file: string; table: string; excerpt: string }[] = [];
    for (const { name, sql } of migrations) {
      for (const hit of findPermissivePolicies(sql)) {
        allHits.push({ file: name, ...hit });
      }
    }
    assert.deepEqual(
      allHits,
      [],
      `forbidden permissive policies in migrations: ${JSON.stringify(allHits)}`
    );
  }
);

pass("RLS remains enabled on members/parents tables in schema.sql", () => {
  for (const table of ["members", "parents", "members_parents"]) {
    assert.match(
      schema,
      new RegExp(`alter table public\\.${table} enable row level security;`)
    );
  }
});

console.log("\nAll members-parents RLS zero-policy contract checks passed.");
