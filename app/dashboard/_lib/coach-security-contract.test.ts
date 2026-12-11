import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const migration = readFileSync(
  resolve(
    "supabase/migrations/20261211140000_coach_security_foundation_v1.sql"
  ),
  "utf8"
);

const schema = readFileSync(resolve("schema.sql"), "utf8");

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function policyBody(sql: string, name: string): string {
  const match = sql.match(
    new RegExp(`create policy "${name}"[\\s\\S]*?;\\n`)
  );
  assert.ok(match, `missing policy ${name}`);
  return match[0];
}

const CL_POLICIES = [
  "coaches_locations_select_managers_same_club",
  "coaches_locations_insert_managers_same_club",
  "coaches_locations_update_managers_same_club",
  "coaches_locations_delete_managers_same_club",
] as const;

function coachesLocationsInvariant(body: string) {
  assert.match(body, /private\.can_manage_club\(\)/);
  assert.match(body, /from public\.coaches as c/);
  assert.match(body, /inner join public\.locations as l/);
  assert.match(body, /l\.id = coaches_locations\.location_id/);
  assert.match(body, /c\.id = coaches_locations\.coach_id/);
  assert.match(body, /c\.club_id is not null/);
  assert.match(body, /l\.club_id is not null/);
  assert.match(
    body,
    /c\.club_id = \(select private\.current_profile_club_id\(\)\)/
  );
  assert.match(
    body,
    /l\.club_id = \(select private\.current_profile_club_id\(\)\)/
  );
  assert.match(body, /c\.club_id = l\.club_id/);
  assert.doesNotMatch(body, /(?<![.\w])club_id\s*=\s*club_id(?![.\w])/);
}

pass("migration is transactional", () => {
  assert.match(migration, /^begin;/m);
  assert.match(migration, /^commit;/m);
  const after = migration.split(/^commit;/m)[1] ?? "";
  assert.equal(after.trim(), "");
});

pass("drops permissive coach USING(true) policies", () => {
  assert.match(
    migration,
    /drop policy if exists "authenticated read coaches"/
  );
  assert.match(
    migration,
    /drop policy if exists "authenticated write coaches"/
  );
});

pass("creates manager same-club coach policies", () => {
  for (const name of [
    "coaches_select_managers_same_club",
    "coaches_insert_managers_same_club",
    "coaches_update_managers_same_club",
    "coaches_delete_managers_same_club",
  ]) {
    assert.match(migration, new RegExp(name));
  }
  assert.match(migration, /private\.can_manage_club\(\)/);
  assert.match(migration, /private\.current_profile_club_id\(\)/);
});

pass("does not enable coach attendance write OR-branch", () => {
  assert.doesNotMatch(migration, /training_session_coaches/);
  assert.doesNotMatch(migration, /coaches\.profile_id|profile_id uuid/);
  assert.doesNotMatch(
    migration,
    /create or replace function private\.can_record_attendance/
  );
  assert.doesNotMatch(
    migration,
    /create or replace function public\.save_training_session_attendance/
  );
});

pass("hardens session roster attendance select to managers", () => {
  assert.match(migration, /training_sessions_select_managers/);
  assert.match(migration, /training_session_members_select_managers/);
  assert.match(migration, /training_session_attendance_select_managers/);
  assert.match(
    migration,
    /drop policy if exists "training_sessions_select_same_club"/
  );
});

pass("narrows anon coach grants", () => {
  assert.match(
    migration,
    /revoke all on table public\.coaches from anon;/
  );
  assert.match(
    migration,
    /grant select, insert, update, delete on table public\.coaches to authenticated;/
  );
});

pass("contains no business-data DML", () => {
  assert.doesNotMatch(migration, /^\s*insert into/im);
  assert.doesNotMatch(migration, /^\s*update public\./im);
  assert.doesNotMatch(migration, /^\s*delete from/im);
});

pass("coaches_locations policies require coach + location same club", () => {
  for (const name of CL_POLICIES) {
    coachesLocationsInvariant(policyBody(migration, name));
  }
  const update = policyBody(
    migration,
    "coaches_locations_update_managers_same_club"
  );
  assert.match(update, /\busing\s*\(/i);
  assert.match(update, /\bwith check\s*\(/i);
});

pass("coaches_locations denies foreign location / coach predicates present", () => {
  // Static contract for cases B/C/D/G/H/I/L: location and coach both bound
  // to current_profile_club_id and to each other. Live RLS = sandbox only.
  for (const name of CL_POLICIES) {
    const body = policyBody(migration, name);
    assert.match(body, /inner join public\.locations as l/);
    assert.match(body, /c\.club_id = l\.club_id/);
  }
});

pass("schema.sql coaches_locations policies match migration", () => {
  for (const name of CL_POLICIES) {
    const mig = policyBody(migration, name).replace(/\s+/g, " ");
    const sch = policyBody(schema, name).replace(/\s+/g, " ");
    assert.equal(sch, mig, `schema drift for ${name}`);
  }
});

pass("no unqualified club_id self-comparison in coaches_locations", () => {
  for (const name of CL_POLICIES) {
    const body = policyBody(migration, name);
    assert.doesNotMatch(body, /(?<![.\w])club_id\s*=\s*club_id(?![.\w])/);
    assert.doesNotMatch(body, /l\.club_id\s*=\s*club_id(?![.\w])/);
    assert.doesNotMatch(body, /c\.club_id\s*=\s*club_id(?![.\w])/);
  }
});

const NOTIF_POLICIES = [
  "notifications_select_managers_same_club",
  "notifications_insert_managers_same_club",
] as const;

function notificationsInvariant(body: string) {
  assert.match(body, /private\.can_manage_club\(\)/);
  assert.match(body, /private\.current_profile_club_id\(\)/);
  assert.match(body, /from public\.groups as g/);
  assert.match(body, /g\.id = notifications\.group_id/);
  assert.match(
    body,
    /g\.club_id = \(select private\.current_profile_club_id\(\)\)/
  );
  assert.match(body, /private\.member_belongs_to_current_club/);
  assert.match(body, /from public\.coaches as c/);
  assert.match(body, /c\.id = notifications\.coach_id/);
  assert.doesNotMatch(body, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(body, /with check\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(body, /(?<![.\w])club_id\s*=\s*club_id(?![.\w])/);
}

pass("drops permissive notifications USING(true) policies", () => {
  assert.match(
    migration,
    /drop policy if exists "authenticated read notifications"/
  );
  assert.match(
    migration,
    /drop policy if exists "authenticated write notifications"/
  );
  assert.doesNotMatch(
    migration,
    /create policy "authenticated read notifications"/
  );
  assert.doesNotMatch(
    migration,
    /create policy "authenticated write notifications"/
  );
});

pass("notifications policies require manager same-club targets", () => {
  for (const name of NOTIF_POLICIES) {
    notificationsInvariant(policyBody(migration, name));
  }
  assert.doesNotMatch(
    migration,
    /create policy "notifications_update/
  );
  assert.doesNotMatch(
    migration,
    /create policy "notifications_delete/
  );
});

pass("schema.sql notifications policies match migration", () => {
  for (const name of NOTIF_POLICIES) {
    const mig = policyBody(migration, name).replace(/\s+/g, " ");
    const sch = policyBody(schema, name).replace(/\s+/g, " ");
    assert.equal(sch, mig, `schema drift for ${name}`);
  }
  assert.doesNotMatch(
    schema,
    /create policy "authenticated read notifications"/
  );
  assert.doesNotMatch(
    schema,
    /create policy "authenticated write notifications"/
  );
});

pass("notifications grants are select+insert only for authenticated", () => {
  assert.match(
    migration,
    /revoke all on table public\.notifications from anon;/
  );
  assert.match(
    migration,
    /revoke all on table public\.notifications from authenticated;/
  );
  assert.match(
    migration,
    /grant select, insert on table public\.notifications to authenticated;/
  );
  assert.match(
    migration,
    /grant all on table public\.notifications to service_role;/
  );
});

pass("group orphan route layout uses ManagerOnlyGate", () => {
  const layout = readFileSync(
    resolve("app/dashboard/group/layout.tsx"),
    "utf8"
  );
  assert.match(layout, /ManagerOnlyGate/);
  assert.doesNotMatch(layout, /using\s*\(\s*true\s*\)/i);
});

console.log("Coach security contract tests complete.");
