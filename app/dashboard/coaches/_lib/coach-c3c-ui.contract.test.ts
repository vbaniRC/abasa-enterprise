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

pass("login identity keeps role and access separate and adds the coach role action", () => {
  const panel = source(
    "app/dashboard/coaches/_components/CoachIdentityPanel.tsx"
  );
  const cards = source(
    "app/dashboard/coaches/_components/CoachIdentityCards.tsx"
  );
  const dialog = source(
    "app/dashboard/coaches/_components/CoachLoginRoleDialog.tsx"
  );

  assert.match(cards, /Login role/);
  assert.match(cards, /Coach access/);
  assert.match(panel, /Change Login Role to Coach/);
  assert.match(panel, /canChangeLoginRoleToCoach/);
  assert.match(panel, /Enable coach access/);
  assert.match(panel, /Remove Coach Role/);
  assert.match(panel, /Unlink login/);
  assert.match(panel, /CoachLoginRoleDialog/);
  assert.match(dialog, /Current role/);
  assert.match(dialog, /New role/);
  assert.match(dialog, /Member/);
  assert.match(dialog, /Coach/);
  assert.match(dialog, /Member and Coach records stay linked/);
  assert.match(dialog, /Cancel/);
  assert.match(dialog, /Confirm role change/);
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /event.key === "Escape"/);
  assert.match(dialog, /bg-surface-overlay/);
  assert.match(dialog, /Saving…/);
  assert.match(dialog, /disabled=\{busy\}/);
  assert.doesNotMatch(panel, /grantCoachAccess\(\{ coachId, profileId: state/);
});

pass("role change is never applied on page load", () => {
  const panel = source(
    "app/dashboard/coaches/_components/CoachIdentityPanel.tsx"
  );
  const page = source("app/dashboard/coaches/[id]/page.tsx");
  assert.match(panel, /onConfirm/);
  assert.match(panel, /changeLoginRoleToCoach/);
  assert.match(panel, /linkedLoginId/);
  assert.doesNotMatch(page, /changeLoginRoleToCoach/);
  const loadEffect = panel.slice(
    panel.indexOf("useEffect(() => {"),
    panel.indexOf("}, [coachId]);")
  );
  assert.match(loadEffect, /getCoachIdentityState/);
  assert.doesNotMatch(loadEffect, /changeLoginRoleToCoach/);
});

console.log("Coach C3c UI contract tests complete.");
