import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATION_PATH =
  "supabase/migrations/20261214131815_rls_grant_club_hardening_v1.sql";

const migration = readFileSync(resolve(MIGRATION_PATH), "utf8");
const actions = readFileSync(
  resolve("app/dashboard/club/_lib/actions.ts"),
  "utf8"
);
const clubData = readFileSync(
  resolve("app/dashboard/club/_lib/data.ts"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("migration drops unsafe club UPDATE policy by exact name", () => {
  assert.match(
    migration,
    /drop policy if exists "club_owner_can_update_logo" on public\.club;/
  );
});

pass("migration revokes client UPDATE on public.club", () => {
  assert.match(
    migration,
    /revoke update on table public\.club from anon, authenticated;/
  );
  assert.doesNotMatch(
    migration,
    /create policy "club_owner_can_update_logo"/i
  );
  assert.doesNotMatch(
    migration,
    /create policy[\s\S]*on public\.club[\s\S]*for update[\s\S]*using\s*\(\s*true\s*\)/i
  );
});

pass("migration revokes create_club EXECUTE from anon and authenticated", () => {
  assert.match(
    migration,
    /revoke all on function public\.create_club\(text\) from anon, authenticated;/
  );
  assert.match(
    migration,
    /grant execute on function public\.create_club\(text\) to service_role;/
  );
});

pass("create_club replacement is SECURITY DEFINER with empty search_path", () => {
  assert.match(
    migration,
    /create or replace function public\.create_club\(club_name text\)/
  );
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /auth\.uid\(\) is null/);
  assert.match(migration, /already linked to a club/);
  assert.match(migration, /insert into public\.club/);
  assert.match(migration, /update public\.profiles/);
  assert.match(migration, /is_owner = true/);
});

pass("migration revokes anon INSERT on club", () => {
  assert.match(
    migration,
    /revoke insert on table public\.club from anon;/
  );
});

pass("migration revokes TRUNCATE/REFERENCES/TRIGGER on priority tables", () => {
  for (const table of [
    "club",
    "profiles",
    "parents",
    "payments",
    "groups",
    "members",
    "members_parents",
    "members_groups",
  ]) {
    assert.match(
      migration,
      new RegExp(
        `revoke truncate, references, trigger on table public\\.${table} from anon, authenticated;`
      )
    );
  }
});

pass("migration does not open permissive USING (true) policies", () => {
  assert.doesNotMatch(migration, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(migration, /with check\s*\(\s*true\s*\)/i);
});

pass("migration does not touch password recovery / auth reset objects", () => {
  assert.doesNotMatch(migration, /recovery/i);
  assert.doesNotMatch(migration, /auth\.users/);
  assert.doesNotMatch(migration, /password/i);
});

pass("club logo/settings DB updates still go through admin client path", () => {
  assert.match(clubData, /createSupabaseAdminClient/);
  assert.match(actions, /requireClub/);
  assert.match(actions, /\.from\("club"\)\s*\.update/);
  assert.match(actions, /updateClubLogoAction/);
});

pass("app has no rpc('create_club') caller dependency", () => {
  // Narrow scan of TS/TSX sources via this file's known club modules + types only.
  // Broader guarantee is maintained by repo grep during authoring; contract locks
  // that club actions do not call the RPC.
  assert.doesNotMatch(actions, /create_club/);
  assert.doesNotMatch(clubData, /create_club/);
});

console.log("\nAll rls-grant-club-hardening contract checks passed.");
