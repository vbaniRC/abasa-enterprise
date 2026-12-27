import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const actions = source("app/dashboard/coaches/_lib/coach-management-actions.ts");
const form = source("app/dashboard/coaches/_components/CoachContactForm.tsx");
const listPage = source("app/dashboard/coaches/page.tsx");
const editPage = source("app/dashboard/coaches/[id]/page.tsx");
const newPage = source("app/dashboard/coaches/new/page.tsx");
const gate = source("app/dashboard/coaches/_lib/coach-management-gate.ts");
const schema = source("app/dashboard/coaches/_lib/coach-schema.ts");
const layout = source("app/dashboard/coaches/layout.tsx");

pass("mutations check the gate before a write", () => {
  const createAt = actions.indexOf("export async function createCoachContact");
  const updateAt = actions.indexOf("export async function updateCoachContact");
  const statusAt = actions.indexOf("export async function setCoachContactActive");
  assert.ok(createAt > 0);
  assert.ok(updateAt > createAt);
  assert.ok(statusAt > updateAt);
  const createBody = actions.slice(createAt, updateAt);
  const updateBody = actions.slice(updateAt, statusAt);
  const statusBody = actions.slice(statusAt);
  for (const body of [createBody, updateBody, statusBody]) {
    const gateAt = body.indexOf("rejectClosedWrites");
    const writeAt = Math.min(
      ...[".insert(", ".update("]
        .map((token) => body.indexOf(token))
        .filter((index) => index >= 0)
    );
    assert.ok(gateAt >= 0);
    assert.ok(writeAt > gateAt);
  }
  assert.doesNotMatch(statusBody, /profile_id:\s*|from\("profiles"\)|from\("training_session/);
  assert.match(statusBody, /\.update\(\{ active \}\)/);
});

pass("writes use the session club and never client identity fields", () => {
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /\.eq\("club_id", access\.clubId\)/);
  assert.doesNotMatch(actions, /input\.clientClubId|input\.profileId|body\.club_id/);
  assert.doesNotMatch(form, /name="clubId"|name="profileId"|name="club_id"|name="profile_id"/);
});

pass("save stays hidden while the gate is closed", () => {
  assert.match(form, /canWrite \?/);
  assert.match(form, /COACH_MANAGEMENT_PREPARED_MESSAGE/);
  assert.match(
    gate,
    /Coach management is being prepared and is not yet available\./
  );
  assert.match(listPage, /COACH_MANAGEMENT_PREPARED_MESSAGE/);
  assert.match(gate, /=== "true"/);
  assert.doesNotMatch(newPage, /process\.env\.COACH_MANAGEMENT_WRITES_ENABLED/);
  assert.doesNotMatch(editPage, /process\.env\.COACH_MANAGEMENT_WRITES_ENABLED/);
});

pass("contact writes do not call coach auth routes", () => {
  assert.doesNotMatch(actions, /create-coach|createUser|auth\.admin/);
  assert.match(actions, /from\("profiles"\)/);
  assert.match(actions, /select\("id, role, coach_access, club_id"\)/);
  assert.doesNotMatch(form, /\/api\/users\/create/);
  const clubActions = source("app/dashboard/club/_lib/actions.ts");
  assert.match(clubActions, /export async function addCoachAction/);
  assert.doesNotMatch(clubActions, /coach-management-actions/);
});

pass("schema probe does not treat the repository as production RLS", () => {
  assert.match(schema, /coach_directory_rls_catalog/);
  assert.match(schema, /policyCatalog/);
  assert.doesNotMatch(schema, /from\("coaches"\)|schema\.sql/);
  assert.match(schema, /return null/);
});

pass("directory is club scoped and omits payroll fields", () => {
  assert.match(
    actions,
    /id, club_id, first_name, last_name, email, phone, active, profile_id/
  );
  assert.doesNotMatch(actions, /\boib\b|\biban\b|cijena_po_satu/);
  assert.match(actions, /coachesVisibleToClub/);
  assert.match(actions, /coachEmailTaken/);
  assert.match(layout, /ManagerOnlyGate/);
  assert.doesNotMatch(listPage, /SERVICE_ROLE|createClient/);
  assert.doesNotMatch(editPage, /\.update\(/);
  assert.doesNotMatch(listPage, /\boib\b|\biban\b|cijena_po_satu/);
});

pass("existing auth and session files are not the contact writer", () => {
  const createCoach = source("app/api/users/create-coach/route.ts");
  assert.match(createCoach, /createUser/);
  assert.doesNotMatch(createCoach, /coach-management-actions/);
  const coachGate = source("app/dashboard/_lib/coach-gate.ts");
  assert.match(coachGate, /hasCoachCapability/);
});

console.log("Coach management security contract complete.");
