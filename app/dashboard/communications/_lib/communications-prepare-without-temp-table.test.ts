import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const migration = readFileSync(
  resolve(
    "supabase/migrations/20261230210000_communications_prepare_without_temp_table_v1.sql"
  ),
  "utf8"
);
const functionBody = migration.slice(
  migration.indexOf("create or replace function public.prepare_communication_campaign")
);

assert.match(migration, /PREPARED ONLY/);
assert.match(functionBody, /prepare_candidate_rows/);
assert.match(functionBody, /private\.require_communication_manager/);
assert.match(functionBody, /e3-draft-/);
assert.match(functionBody, /private\.communication_classify_email/);
assert.match(functionBody, /security definer/);
assert.match(functionBody, /set search_path = ''/);
assert.match(functionBody, /'queued', false/);
assert.match(functionBody, /'provider_called', false/);
assert.doesNotMatch(functionBody, /e3_candidates/);
assert.doesNotMatch(functionBody, /temporary table/i);
assert.doesNotMatch(migration, /sending_enabled\s*=\s*true/);

console.log("PASS prepare without temporary table source checks");
