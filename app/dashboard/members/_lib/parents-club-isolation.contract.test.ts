/**
 * Parent club isolation — source contract.
 * Synthetic review only. Does not connect to a database.
 *
 * Run:
 *   npx --yes tsx app/dashboard/members/_lib/parents-club-isolation.contract.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATION = "supabase/migrations/20261216220000_parents_club_id_v1.sql";
const SCHEMA = "schema.sql";
const TYPES = "types/supabase.ts";
const IMPORT_TYPES = "app/dashboard/members/import/_lib/types.ts";
const MIGRATION_B = "docs/migrations/members-import-1-6-bulk-rpc-draft.sql";
const CREATE_PARENT = "app/api/users/create-parent/route.ts";

function read(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function stripSqlComments(sql: string) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*--[^\n]*$/gm, "");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const migration = read(MIGRATION);
const executable = stripSqlComments(migration);
const schema = read(SCHEMA);
const types = read(TYPES);

pass("migration names the club table that exists in schema.sql", () => {
  assert.match(executable, /references public\.club \(id\)/i);
  assert.match(schema, /create table if not exists public\.club \(/);
  assert.doesNotMatch(executable, /references public\.clubs\b/i);
});

pass("migration adds mandatory parents.club_id and a club index", () => {
  assert.match(
    executable,
    /add column club_id uuid not null\s+constraint parents_club_id_fkey\s+references public\.club \(id\)\s+on delete cascade/i
  );
  assert.match(executable, /create index idx_parents_club_id on public\.parents \(club_id\)/i);
  assert.doesNotMatch(executable, /add column club_id[^;]*default/i);
});

pass("migration refuses existing parent rows instead of assigning a club", () => {
  assert.match(executable, /from public\.parents/);
  assert.match(executable, /parent_count > 0/);
  assert.match(executable, /owner-approved backfill/);
  assert.match(executable, /No rows were changed/);
  assert.doesNotMatch(executable, /update public\.parents/i);
  assert.doesNotMatch(executable, /delete from public\.parents/i);
  assert.doesNotMatch(executable, /delete from public\.members\b/i);
});

pass("cross-club protection covers links and later club changes", () => {
  assert.match(executable, /create trigger trg_members_parents_same_club/);
  assert.match(executable, /before insert or update on public\.members_parents/i);
  assert.match(executable, /create trigger trg_parents_club_id_keeps_links/);
  assert.match(executable, /before update of club_id on public\.parents/i);
  assert.match(executable, /create trigger trg_members_club_id_keeps_links/);
  assert.match(executable, /before update of club_id on public\.members/i);
  assert.match(executable, /cross-club parent link rejected/);
  assert.match(executable, /parent club change would break a member link/);
  assert.match(executable, /member club change would break a parent link/);
  assert.match(executable, /for update/);
  assert.match(executable, /set search_path = ''/);
  assert.doesNotMatch(executable, /security definer/i);
});

pass("migration does not add permissive RLS or table grants", () => {
  assert.doesNotMatch(executable, /create\s+policy/i);
  assert.doesNotMatch(executable, /disable\s+row\s+level\s+security/i);
  assert.doesNotMatch(executable, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(executable, /with\s+check\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(executable, /\bgrant\b/i);
  assert.match(executable, /RLS must already be enabled/);
  assert.match(executable, /permissive policy/);
  assert.match(executable, /revoke all on function public\.enforce_members_parents_same_club\(\) from public/i);
});

pass("migration does not touch Auth, profiles, or Members Import", () => {
  assert.doesNotMatch(executable, /auth\.users/i);
  assert.doesNotMatch(executable, /public\.profiles/i);
  assert.doesNotMatch(executable, /invite/i);
  assert.doesNotMatch(executable, /import_members_batch/i);
  assert.doesNotMatch(executable, /writes_enabled/i);
});

pass("schema.sql mirror includes club_id, index, and the same triggers", () => {
  assert.match(
    schema,
    /club_id uuid not null references public\.club\(id\) on delete cascade/
  );
  assert.match(schema, /idx_parents_club_id/);
  assert.match(schema, /trg_members_parents_same_club/);
  assert.match(schema, /trg_parents_club_id_keeps_links/);
  assert.match(schema, /trg_members_club_id_keeps_links/);
  assert.match(
    schema,
    /alter table public\.parents enable row level security;/
  );
  assert.match(
    schema,
    /alter table public\.members_parents enable row level security;/
  );
});

pass("generated parent types require club_id and keep the club foreign key", () => {
  const start = types.indexOf("\n      parents: {");
  assert.ok(start > 0);
  const slice = types.slice(start, start + 1400);
  assert.match(slice, /club_id: string/);
  assert.match(slice, /parents_club_id_fkey/);
  assert.match(slice, /referencedRelation: "club"/);
});

pass("import write gates and Migration B stay disabled and untouched in source", () => {
  assert.match(
    read(IMPORT_TYPES),
    /export const IMPORT_PRODUCTION_WRITES_ENABLED = false;/
  );
  const migrationB = read(MIGRATION_B);
  assert.match(migrationB, /writes_enabled boolean not null default false/);
  assert.match(migrationB, /v_writes_enabled boolean := false/);
  assert.match(migrationB, /DO NOT APPLY/);
});

pass("create-parent Auth route remains outside this migration", () => {
  const route = read(CREATE_PARENT);
  assert.match(route, /auth\.admin\.createUser/);
  assert.match(route, /role: "parent"/);
  assert.doesNotMatch(migration, /create-parent/);
});

console.log("\nAll parent club isolation contract checks passed.");
