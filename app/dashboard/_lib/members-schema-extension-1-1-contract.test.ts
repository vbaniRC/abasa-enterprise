/**
 * Static contract: Members Schema Extension 1.1 migration is additive-only.
 * Run: npx --yes tsx app/dashboard/_lib/members-schema-extension-1-1-contract.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATION_PATH =
  "supabase/migrations/20261215140000_members_identity_fields_v1.sql";
const SCHEMA_PATH = "schema.sql";
const DOCS_PATH = "docs/migrations/members-schema-extension-1-1.md";

const migration = readFileSync(resolve(MIGRATION_PATH), "utf8");
const schema = readFileSync(resolve(SCHEMA_PATH), "utf8");
const docs = readFileSync(resolve(DOCS_PATH), "utf8");

/** Executable SQL only (strip -- line comments) for negative DDL checks. */
const migrationSql = migration
  .split("\n")
  .map((line) => line.replace(/--.*$/, ""))
  .join("\n");

const IDENTITY_COLUMNS = [
  "external_code",
  "oib",
  "gender",
  "address",
] as const;

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("migration adds all four identity columns with IF NOT EXISTS", () => {
  for (const col of IDENTITY_COLUMNS) {
    assert.match(
      migration,
      new RegExp(
        `alter table public\\.members\\s+add column if not exists ${col} text null;`,
        "i"
      )
    );
  }
});

pass("migration creates partial unique indexes for external_code and oib", () => {
  assert.match(
    migration,
    /create unique index if not exists idx_members_club_external_code_unique[\s\S]*?\(club_id, external_code\)[\s\S]*?where external_code is not null and btrim\(external_code\) <> '';/i
  );
  assert.match(
    migration,
    /create unique index if not exists idx_members_club_oib_unique[\s\S]*?\(club_id, oib\)[\s\S]*?where oib is not null and btrim\(oib\) <> '';/i
  );
});

pass("migration executable SQL does not DROP / ALTER POLICY / GRANT", () => {
  assert.doesNotMatch(migrationSql, /\bdrop\b/i);
  assert.doesNotMatch(migrationSql, /\balter\s+policy\b/i);
  assert.doesNotMatch(migrationSql, /\bgrant\b/i);
  assert.doesNotMatch(migrationSql, /\brevoke\b/i);
});

pass("migration does not add NOT NULL on the new identity columns", () => {
  for (const col of IDENTITY_COLUMNS) {
    assert.doesNotMatch(
      migrationSql,
      new RegExp(`add column if not exists ${col}[^;]*not null`, "i")
    );
    assert.doesNotMatch(
      migrationSql,
      new RegExp(`alter column ${col}[^;]*set not null`, "i")
    );
  }
});

pass("migration executable SQL does not use CREATE INDEX CONCURRENTLY", () => {
  assert.doesNotMatch(
    migrationSql,
    /create\s+(unique\s+)?index\s+concurrently/i
  );
});

pass("schema.sql members definition includes the four columns", () => {
  const membersBlock = schema.match(
    /create table if not exists public\.members \(([\s\S]*?)\);/i
  );
  assert.ok(membersBlock, "public.members create table block missing");
  const body = membersBlock[1];
  for (const col of IDENTITY_COLUMNS) {
    assert.match(body, new RegExp(`\\b${col}\\s+text\\b`, "i"));
  }
});

pass("schema.sql includes the partial unique indexes", () => {
  assert.match(
    schema,
    /create unique index if not exists idx_members_club_external_code_unique[\s\S]*?\(club_id, external_code\)[\s\S]*?where external_code is not null and btrim\(external_code\) <> '';/i
  );
  assert.match(
    schema,
    /create unique index if not exists idx_members_club_oib_unique[\s\S]*?\(club_id, oib\)[\s\S]*?where oib is not null and btrim\(oib\) <> '';/i
  );
});

pass("docs cover empty→NULL, rollback, and locking / CI review-only", () => {
  assert.match(docs, /normalize.*NULL/i);
  assert.match(docs, /drop index if exists/i);
  dropColumnDocs();
  assert.match(docs, /ACCESS EXCLUSIVE/i);
  assert.match(docs, /CONCURRENTLY/i);
  assert.match(docs, /Do not auto-apply to production/i);
  assert.match(docs, /no `supabase db push`|no production credentials/i);

  function dropColumnDocs() {
    assert.match(docs, /drop column if exists/i);
  }
});

pass("member CRUD actions do not select/insert identity columns yet", () => {
  const createUpdate = readFileSync(
    resolve("app/dashboard/members/actions.ts"),
    "utf8"
  );
  const listActions = readFileSync(
    resolve("app/dashboard/members/_lib/actions.ts"),
    "utf8"
  );
  for (const source of [createUpdate, listActions]) {
    assert.doesNotMatch(source, /\bexternal_code\b/);
    assert.doesNotMatch(source, /\bgender\b/);
    assert.doesNotMatch(source, /\boib\s*:/);
    // Forbid selecting/writing the address column (allow phrases like "email address").
    assert.doesNotMatch(source, /["']address["']/);
    assert.doesNotMatch(source, /\baddress\s*:/);
  }
});

pass("generated supabase members Row does not yet include identity columns", () => {
  const types = readFileSync(resolve("types/supabase.ts"), "utf8");
  const membersMatch = types.match(
    /members:\s*\{[\s\S]*?Row:\s*\{([\s\S]*?)\}/
  );
  assert.ok(membersMatch, "members Row type missing");
  const row = membersMatch[1];
  for (const col of IDENTITY_COLUMNS) {
    assert.doesNotMatch(row, new RegExp(`\\b${col}\\b`));
  }
});

console.log("\nAll members-schema-extension-1-1 contract checks passed.");
