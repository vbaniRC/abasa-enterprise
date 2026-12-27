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

pass("coach profile separates member, coach, and login identities", () => {
  const page = source("app/dashboard/coaches/[id]/page.tsx");
  const header = source(
    "app/dashboard/coaches/_components/CoachProfileHeader.tsx"
  );
  const cards = source(
    "app/dashboard/coaches/_components/CoachIdentityCards.tsx"
  );
  const assignments = source(
    "app/dashboard/coaches/_components/CoachTrainingAssignments.tsx"
  );

  assert.match(page, /CoachProfileHeader/);
  assert.match(page, /Personal Information/);
  assert.match(page, /CoachIdentityPanel/);
  assert.match(page, /CoachTrainingAssignments/);
  assert.match(page, /Administrative actions/);
  assert.match(page, /CoachContactForm/);
  assert.match(page, /CoachPhotoUpload/);
  assert.match(page, /CoachRowActions/);
  assert.match(header, /MemberAvatar/);
  assert.match(header, /memberLinkLabel/);
  assert.match(header, /loginLinkLabel/);
  assert.match(header, /coachActivityLabel/);
  assert.match(header, /break-words/);
  assert.match(cards, /Member Identity/);
  assert.match(cards, /No Member linked/);
  assert.match(cards, /Open member profile/);
  assert.match(cards, /Login Identity/);
  assert.match(cards, /No login linked/);
  assert.match(cards, /coachAccessStatusLabel/);
  assert.match(cards, /never inferred from a name or email/);
  assert.match(assignments, /Training Assignments/);
  assert.match(assignments, /Open training sessions/);
  assert.match(assignments, /No upcoming training session assignments/);
  assert.doesNotMatch(page, /from \"@\/utils\/supabase\/client\"/);
  assert.doesNotMatch(cards, /password|access_token|refresh_token/i);
});

pass("profile reads stay club scoped and do not assign coaches", () => {
  const actions = source(
    "app/dashboard/coaches/_lib/coach-profile-assignment-actions.ts"
  );
  const identity = source(
    "app/dashboard/coaches/_lib/coach-identity-actions.ts"
  );
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /\.eq\("club_id", access\.clubId\)/);
  assert.match(actions, /from\("schedule"\)/);
  assert.match(actions, /from\("training_session_coaches"\)/);
  assert.match(actions, /from\("training_sessions"\)/);
  assert.match(actions, /\.eq\("status", "scheduled"\)/);
  assert.match(actions, /\.gte\("session_date", today\)/);
  assert.doesNotMatch(actions, /training_session_coaches[\s\S]*\.limit\(50\)/);
  assert.doesNotMatch(actions, /assign_training_session_coach/);
  assert.doesNotMatch(actions, /revoke_training_session_coach/);
  assert.doesNotMatch(actions, /\.insert\(|\.update\(|\.delete\(/);
  assert.match(identity, /full_name/);
  assert.doesNotMatch(identity, /encrypted_password|access_token/);
});

pass("existing identity writes and photo flow stay in place", () => {
  const panel = source(
    "app/dashboard/coaches/_components/CoachIdentityPanel.tsx"
  );
  const photo = source(
    "app/dashboard/coaches/_components/CoachPhotoUpload.tsx"
  );
  const layout = source("app/dashboard/coaches/layout.tsx");
  assert.match(panel, /grantCoachAccess/);
  assert.match(panel, /revokeCoachAccess/);
  assert.match(panel, /unlinkCoachMember/);
  assert.match(panel, /unlinkCoachLogin/);
  assert.match(photo, /uploadCoachPhotoAction/);
  assert.match(photo, /removeCoachPhotoAction/);
  assert.match(photo, /object-cover|MemberAvatar/);
  assert.match(photo, /Selected photo:/);
  assert.match(photo, /Selected file:/);
  assert.match(
    source("app/dashboard/coaches/[id]/page.tsx"),
    /Photograph changes are not available/
  );
  assert.doesNotMatch(
    source("app/dashboard/coaches/[id]/page.tsx"),
    /until coach photo management is enabled/
  );
  assert.match(layout, /ManagerOnlyGate/);
});

console.log("Coach C3b UI contract tests complete.");
