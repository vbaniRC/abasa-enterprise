import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  hasCoachCapability,
  isClubManagerProfile,
  navKeysForAccess,
} from "@/app/dashboard/_lib/authz-shared";
import {
  decideCoachLoginUnlink,
  decideGrantCoachAccess,
  decideMemberCoachLink,
  nextRoleAfterCoachAccessGrant,
  nextRoleAfterCoachAccessRevoke,
  resolveCoachPhotoSource,
  unverifiedEmailMatchCreatesLink,
  coachAccessStatusLabel,
  loginProfileRoleLabel,
} from "@/app/dashboard/coaches/_lib/coach-identity";
import {
  buildCoachPhotoObjectPath,
  isCoachPhotoPathOwnedByClub,
} from "@/app/dashboard/coaches/_lib/coach-photos";
import { validateCoachPhotoFile } from "@/app/dashboard/coaches/_lib/coach-photos";

const CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const COACH = "33333333-3333-4333-8333-333333333333";
const PROFILE = "44444444-4444-4444-8444-444444444444";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("member becomes coach without losing the member link decision", () => {
  const created = decideMemberCoachLink({
    managerClubId: CLUB,
    memberClubId: CLUB,
    existingCoachIdForMember: null,
    memberId: 12,
  });
  assert.deepEqual(created, { ok: true, action: "create" });
});

pass("existing linked coach is returned idempotently", () => {
  const existing = decideMemberCoachLink({
    managerClubId: CLUB,
    memberClubId: CLUB,
    existingCoachIdForMember: COACH,
    memberId: 12,
  });
  assert.deepEqual(existing, { ok: true, action: "existing", coachId: COACH });
  const repeated = decideMemberCoachLink({
    managerClubId: CLUB,
    memberClubId: CLUB,
    existingCoachIdForMember: COACH,
    requestedCoachId: COACH,
    memberId: 12,
  });
  assert.equal(repeated.ok, true);
});

pass("duplicate linking to another coach is rejected", () => {
  const duplicate = decideMemberCoachLink({
    managerClubId: CLUB,
    memberClubId: CLUB,
    existingCoachIdForMember: COACH,
    requestedCoachId: "55555555-5555-4555-8555-555555555555",
    memberId: 12,
  });
  assert.equal(duplicate.ok, false);
});

pass("cross-club member linking is rejected", () => {
  const cross = decideMemberCoachLink({
    managerClubId: CLUB,
    memberClubId: OTHER,
    existingCoachIdForMember: null,
    memberId: 12,
  });
  assert.equal(cross.ok, false);
});

pass("cross-club coach linking is rejected", () => {
  const cross = decideMemberCoachLink({
    managerClubId: CLUB,
    memberClubId: CLUB,
    coachClubId: OTHER,
    existingCoachIdForMember: null,
    requestedCoachId: COACH,
    memberId: 12,
  });
  assert.equal(cross.ok, false);
});

pass("unverified email matches do not create links", () => {
  assert.equal(unverifiedEmailMatchCreatesLink(), false);
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  assert.match(source, /Link that contact explicitly instead of matching by email/);
  assert.doesNotMatch(source, /\.ilike\(/);
  assert.match(source, /member_id: memberId/);
});

pass("OWNER plus coach keeps manager role", () => {
  const grant = decideGrantCoachAccess({
    managerClubId: CLUB,
    coachClubId: CLUB,
    coachProfileId: null,
    target: {
      id: PROFILE,
      role: "owner",
      is_owner: true,
      club_id: CLUB,
    },
    profileAlreadyLinkedCoachId: null,
    coachId: COACH,
  });
  assert.equal(grant.ok, true);
  if (grant.ok) {
    assert.equal(grant.preserveRole, true);
  }
  assert.equal(
    nextRoleAfterCoachAccessGrant({
      id: PROFILE,
      role: "owner",
      is_owner: true,
      club_id: CLUB,
    }),
    "owner"
  );
  assert.equal(
    isClubManagerProfile({ role: "owner", is_owner: true }),
    true
  );
});

pass("administrator plus coach keeps admin role", () => {
  assert.equal(
    nextRoleAfterCoachAccessGrant({
      id: PROFILE,
      role: "admin",
      is_owner: false,
      club_id: CLUB,
    }),
    "admin"
  );
  assert.equal(
    nextRoleAfterCoachAccessRevoke({
      id: PROFILE,
      role: "admin",
      is_owner: false,
      club_id: CLUB,
    }),
    "admin"
  );
});

pass("invalid existing coach id does not create a contact", () => {
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  assert.match(source, /input\.existingCoachId != null/);
  assert.match(source, /Coach not found/);
});

pass("grant links the contact before enabling coach access", () => {
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  const grantAt = source.indexOf("export async function grantCoachAccess");
  const revokeAt = source.indexOf("export async function revokeCoachAccess");
  const body = source.slice(grantAt, revokeAt);
  assert.ok(body.indexOf('.update({ profile_id: profileId })') < body.indexOf("coach_access: true"));
  assert.match(body, /alreadyLinked/);
  assert.match(body, /if \(!alreadyLinked\)/);
});

pass("login unlink fails closed when the profile read fails", () => {
  const failedRead = decideCoachLoginUnlink({
    profileLoad: "error",
    profileHasCoachAccess: false,
  });
  assert.equal(failedRead.ok, false);
  if (!failedRead.ok) {
    assert.equal(
      failedRead.message,
      "Could not verify coach access for this login."
    );
  }

  const stillEnabled = decideCoachLoginUnlink({
    profileLoad: "found",
    profileHasCoachAccess: true,
  });
  assert.equal(stillEnabled.ok, false);

  const accessRemoved = decideCoachLoginUnlink({
    profileLoad: "found",
    profileHasCoachAccess: false,
  });
  assert.equal(accessRemoved.ok, true);

  const missingLogin = decideCoachLoginUnlink({
    profileLoad: "missing",
    profileHasCoachAccess: false,
  });
  assert.equal(missingLogin.ok, true);

  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  const unlinkAt = source.indexOf("export async function unlinkCoachLogin");
  const loadAt = source.indexOf("async function loadClubProfile");
  const body = source.slice(unlinkAt, loadAt);
  assert.match(body, /decideCoachLoginUnlink/);
  assert.match(body, /loaded\.status/);
  assert.doesNotMatch(
    body,
    /if \(target && profileHasCoachAccess\(target\)\)/
  );
  assert.match(source, /if \(error\) \{\s*return \{ status: "error" \};/);
});

pass("identity panel still loads before the C2 migration", () => {
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  const stateAt = source.indexOf("export async function getCoachIdentityState");
  const body = source.slice(stateAt);
  assert.match(body, /schema\.identityReady/);
  assert.match(body, /loadClubProfile\(\s*access\.clubId,\s*coach\.profile_id,\s*schema\.identityReady\s*\)/);
  assert.match(source, /includeCoachAccess = true/);
  assert.match(source, /\.select\("id, role, is_owner, club_id, full_name"\)/);
  assert.match(
    source,
    /\.select\("id, role, is_owner, club_id, coach_access, full_name"\)/
  );
});

pass("legacy coach login writers enable coach_access", () => {
  const createCoach = readFileSync(
    resolve("app/api/users/create-coach/route.ts"),
    "utf8"
  );
  const createUser = readFileSync(resolve("app/api/users/create/route.ts"), "utf8");
  assert.match(createCoach, /coach_access: true/);
  assert.match(createUser, /role === "coach"/);
  assert.match(createUser, /coach_access: true/);
});

pass("OWNER with coach role loses coach capability after revoke", () => {
  assert.equal(
    nextRoleAfterCoachAccessRevoke({
      id: PROFILE,
      role: "coach",
      is_owner: true,
      club_id: CLUB,
    }),
    "owner"
  );
  assert.equal(
    hasCoachCapability({ role: "owner", coachAccess: false }),
    false
  );
});

pass("cleared coach_access overrides a leftover coach role", () => {
  assert.equal(
    hasCoachCapability({ role: "coach", coachAccess: false }),
    false
  );
});

pass("existing coach-only user keeps coach capability", () => {
  assert.equal(hasCoachCapability({ role: "coach" }), true);
  assert.equal(
    nextRoleAfterCoachAccessRevoke({
      id: PROFILE,
      role: "coach",
      is_owner: false,
      club_id: CLUB,
    }),
    "member"
  );
});

pass("OWNER-only user is not treated as a coach", () => {
  assert.equal(
    hasCoachCapability({ role: "owner", coachAccess: false }),
    false
  );
  const keys = navKeysForAccess({
    canManageClub: true,
    role: "owner",
    coachAccess: false,
  });
  assert.ok(keys.includes("coaches"));
  assert.ok(!keys.includes("my-training-sessions"));
});

pass("OWNER plus coach can open manager workspace and my training sessions", () => {
  const keys = navKeysForAccess({
    canManageClub: true,
    role: "owner",
    coachAccess: true,
  });
  assert.ok(keys.includes("dashboard"));
  assert.ok(keys.includes("coaches"));
  assert.ok(keys.includes("my-training-sessions"));
  assert.ok(!keys.includes("my-work-hours" as never));
});

pass("grant rejects cross-club login", () => {
  const grant = decideGrantCoachAccess({
    managerClubId: CLUB,
    coachClubId: CLUB,
    coachProfileId: null,
    target: {
      id: PROFILE,
      role: "coach",
      is_owner: false,
      club_id: OTHER,
    },
    profileAlreadyLinkedCoachId: null,
    coachId: COACH,
  });
  assert.equal(grant.ok, false);
});

pass("member photo is reused without copying", () => {
  const shared = resolveCoachPhotoSource({
    coachPhotoPath: null,
    memberPhotoPath: `${CLUB}/12/photo.jpg`,
  });
  assert.deepEqual(shared, {
    path: `${CLUB}/12/photo.jpg`,
    source: "member",
  });
  const own = resolveCoachPhotoSource({
    coachPhotoPath: `${CLUB}/coaches/${COACH}/photo.jpg`,
    memberPhotoPath: `${CLUB}/12/photo.jpg`,
  });
  assert.equal(own.source, "coach");
});

pass("coach photo path is club and coach scoped", () => {
  const path = buildCoachPhotoObjectPath(CLUB, COACH, "Ana Horvat.PNG");
  assert.equal(isCoachPhotoPathOwnedByClub(path, CLUB, COACH), true);
  assert.equal(isCoachPhotoPathOwnedByClub(path, OTHER, COACH), false);
  assert.equal(
    isCoachPhotoPathOwnedByClub(`${CLUB}/12/photo.jpg`, CLUB, COACH),
    false
  );
});

pass("invalid and oversized coach photos are rejected", () => {
  const badType = validateCoachPhotoFile(
    { type: "application/pdf", size: 1200 } as File,
    "notes.pdf"
  );
  assert.equal(badType.ok, false);
  const oversized = validateCoachPhotoFile(
    { type: "image/jpeg", size: 6 * 1024 * 1024 } as File,
    "big.jpg"
  );
  assert.equal(oversized.ok, false);
  const valid = validateCoachPhotoFile(
    { type: "image/webp", size: 1200 } as File,
    "ok.webp"
  );
  assert.equal(valid.ok, true);
});

pass("C2 migration stays non-destructive and explicit", () => {
  const migration = readFileSync(
    resolve("supabase/migrations/20261227140000_coaches_staff_c2_identity_v1.sql"),
    "utf8"
  );
  assert.match(migration, /add column if not exists member_id/);
  assert.match(migration, /add column if not exists photo_path/);
  assert.match(migration, /add column if not exists coach_access/);
  assert.match(migration, /idx_coaches_club_member_unique/);
  assert.match(migration, /Member and coach must belong to the same club/);
  assert.doesNotMatch(migration, /delete from public\.members/i);
  assert.doesNotMatch(migration, /delete from public\.coaches/i);
  assert.match(migration, /member-photos/);
  assert.doesNotMatch(migration, /create bucket/i);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.match(migration, /current_profile_is_owner/);
  assert.match(migration, /coaches_locations', 'notifications'/);
  assert.match(migration, /ON DELETE CASCADE/);
  assert.match(migration, /trg_profiles_coach_role_sets_access/);
});

pass("member remains a member after coach assignment", () => {
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  assert.doesNotMatch(source, /from\("members"\)[\s\S]{0,80}\.update\(/);
  assert.doesNotMatch(source, /from\("members"\)[\s\S]{0,80}\.delete\(/);
  assert.match(source, /Login access was not changed/);
});

pass("identity writes do not change training assignments", () => {
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  assert.doesNotMatch(source, /training_session_coaches/);
  assert.doesNotMatch(source, /assign_training_session_coach/);
});

pass("profile identity labels keep OWNER and administrator coach roles distinct", () => {
  assert.equal(coachAccessStatusLabel(true), "Coach access enabled");
  assert.equal(coachAccessStatusLabel(false), "Coach access disabled");
  assert.equal(loginProfileRoleLabel({ role: "owner", is_owner: true }), "Owner");
  assert.equal(
    loginProfileRoleLabel({ role: "admin", is_owner: false }),
    "Administrator"
  );
  assert.equal(unverifiedEmailMatchCreatesLink(), false);
});

pass("OWNER plus coach training gate uses coach capability", () => {
  const gate = readFileSync(resolve("app/dashboard/_lib/coach-gate.ts"), "utf8");
  const sessions = readFileSync(
    resolve("app/dashboard/my-training-sessions/_lib/data.ts"),
    "utf8"
  );
  assert.match(gate, /hasCoachCapability/);
  assert.match(sessions, /requireClubCoach/);
  assert.match(sessions, /\.eq\("profile_id", coach\.profile\.id\)/);
});

pass("photo replacement and removal stay on the coach path", () => {
  const source = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-photo-actions.ts"),
    "utf8"
  );
  assert.match(source, /Photo replaced/);
  assert.match(source, /removeCoachPhotoAction/);
  assert.match(source, /linked member photo was left unchanged/i);
  assert.doesNotMatch(source, /from\("members"\)[\s\S]{0,80}\.update\(/);
  assert.match(source, /uploadError/);
});

pass("assign as coach is on the members actions menu", () => {
  const menu = readFileSync(
    resolve("app/dashboard/members/_components/MemberActionsMenu.tsx"),
    "utf8"
  );
  assert.match(menu, /Assign as Coach|MemberAssignCoachAction/);
});

console.log("Coach identity C2 tests complete.");
