import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

const actions = source("app/dashboard/communications/_lib/compose-actions.ts");
const migration = source(
  "supabase/migrations/20261230190000_communications_prepare_campaign_privilege_v1.sql"
);
const e3 = source(
  "supabase/migrations/20261230120000_communications_e3_compose_recipients_v1.sql"
);

assert.match(actions, /rpc\("prepare_communication_campaign"/);
assert.doesNotMatch(actions, /rpc\("preparecommunicationcampaign"/);
assert.doesNotMatch(actions, /rpc\("prepareCommunicationCampaign"/);
assert.match(actions, /schema cache/);
assert.match(e3, /security definer/);
assert.match(migration, /alter function public\.prepare_communication_campaign\(uuid\) security definer/);
assert.match(migration, /owner to %I/);
assert.match(migration, /grant select on table public\.communication_campaigns to authenticated/);
assert.doesNotMatch(
  migration,
  /grant (insert|update|delete|all) on table public\.communication_campaigns to authenticated/
);
assert.match(migration, /PREPARED ONLY/);
assert.doesNotMatch(migration, /sending_enabled\s*=\s*true/);

console.log("PASS prepare campaign privilege source checks");
