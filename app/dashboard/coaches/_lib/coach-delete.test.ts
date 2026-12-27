import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  canOwnerDeleteCoach,
  coachDeleteBlockers,
  decideCoachDeletion,
  emptyCoachDeleteDependencies,
} from "@/app/dashboard/coaches/_lib/coach-delete";

const CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("OWNER can delete an eligible coach", () => {
  assert.equal(canOwnerDeleteCoach({ role: "owner", is_owner: true }), true);
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: true,
    alreadyMissing: false,
    dependencies: emptyCoachDeleteDependencies(),
  });
  assert.deepEqual(decision, { ok: true, action: "delete" });
});

pass("administrator cannot delete", () => {
  assert.equal(canOwnerDeleteCoach({ role: "admin", is_owner: false }), false);
  const decision = decideCoachDeletion({
    actor: { role: "admin", is_owner: false },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: true,
    alreadyMissing: false,
    dependencies: emptyCoachDeleteDependencies(),
  });
  assert.equal(decision.ok, false);
});

pass("coach cannot delete", () => {
  const decision = decideCoachDeletion({
    actor: { role: "coach", is_owner: false },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: true,
    alreadyMissing: false,
    dependencies: emptyCoachDeleteDependencies(),
  });
  assert.equal(decision.ok, false);
});

pass("cross-club deletion is rejected", () => {
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: OTHER,
    confirmed: true,
    alreadyMissing: false,
    dependencies: emptyCoachDeleteDependencies(),
  });
  assert.equal(decision.ok, false);
});

pass("linked member remains a blocking dependency", () => {
  const blockers = coachDeleteBlockers({
    ...emptyCoachDeleteDependencies(),
    linkedMember: true,
  });
  assert.match(blockers.join(" "), /never deletes a member/);
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: true,
    alreadyMissing: false,
    dependencies: { ...emptyCoachDeleteDependencies(), linkedMember: true },
  });
  assert.equal(decision.ok, false);
});

pass("linked auth profile remains a blocking dependency", () => {
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: true,
    alreadyMissing: false,
    dependencies: { ...emptyCoachDeleteDependencies(), linkedLogin: true },
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.match(decision.message, /Auth account and profile stay in place/);
  }
});

pass("protected assignments block deletion", () => {
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: true,
    alreadyMissing: false,
    dependencies: {
      ...emptyCoachDeleteDependencies(),
      trainingAssignments: 1,
    },
  });
  assert.equal(decision.ok, false);
});

pass("historical records remain protected", () => {
  const blockers = coachDeleteBlockers({
    ...emptyCoachDeleteDependencies(),
    attendanceRecords: 2,
    scheduleReferences: 1,
  });
  assert.equal(blockers.length, 2);
});

pass("cancel and missing confirmation perform no mutation", () => {
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: CLUB,
    confirmed: false,
    alreadyMissing: false,
    dependencies: emptyCoachDeleteDependencies(),
  });
  assert.equal(decision.ok, false);
  const ui = readFileSync(
    resolve("app/dashboard/coaches/_components/CoachRowActions.tsx"),
    "utf8"
  );
  assert.match(ui, /Cancel/);
  assert.match(ui, /Permanently Delete/);
  assert.match(ui, /setDeleteOpen\(false\)/);
});

pass("repeated deletion is handled safely", () => {
  const decision = decideCoachDeletion({
    actor: { role: "owner", is_owner: true },
    managerClubId: CLUB,
    coachClubId: null,
    confirmed: true,
    alreadyMissing: true,
    dependencies: emptyCoachDeleteDependencies(),
  });
  assert.deepEqual(decision, { ok: true, action: "already_deleted" });
});

pass("database failures do not delete related records", () => {
  const actions = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-delete-actions.ts"),
    "utf8"
  );
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /isClubOwnerProfile/);
  assert.match(actions, /\.from\("coaches"\)\s*\.delete\(\)/);
  assert.doesNotMatch(actions, /from\("members"\)[\s\S]{0,40}\.delete\(/);
  assert.doesNotMatch(actions, /from\("profiles"\)[\s\S]{0,40}\.delete\(/);
  assert.doesNotMatch(actions, /from\("training_sessions"\)[\s\S]{0,40}\.delete\(/);
  assert.doesNotMatch(actions, /from\("attendance"\)[\s\S]{0,40}\.delete\(/);
  assert.match(actions, /Related records were left unchanged/);
  assert.match(actions, /identityReady/);
  assert.match(actions, /member_id, photo_path/);
});

pass("linked login can be unlinked without deleting the profile", () => {
  const actions = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  const panel = readFileSync(
    resolve("app/dashboard/coaches/_components/CoachIdentityPanel.tsx"),
    "utf8"
  );
  assert.match(actions, /export async function unlinkCoachLogin/);
  assert.match(actions, /profile_id: null/);
  assert.match(actions, /Auth account, profile, coach contact, and training history were kept/);
  assert.match(actions, /Could not verify coach access for this login/);
  assert.doesNotMatch(actions, /from\("profiles"\)[\s\S]{0,40}\.delete\(/);
  assert.match(panel, /Unlink login/);
});

console.log("Coach delete tests complete.");
