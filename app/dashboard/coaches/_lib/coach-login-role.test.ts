import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  decideMemberToCoachRoleChange,
  isLoginRoleChangeActor,
  nextRoleAfterCoachAccessGrant,
  nextRoleAfterCoachAccessRevoke,
} from "@/app/dashboard/coaches/_lib/coach-identity";

const CLUB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACTOR = "00000000-0000-4000-8000-000000000001";
const TARGET = "00000000-0000-4000-8000-000000000003";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function eligibleTarget() {
  return {
    id: TARGET,
    role: "member",
    is_owner: false,
    club_id: CLUB,
    coach_access: true,
  };
}

pass("OWNER and administrator actors are eligible", () => {
  assert.equal(isLoginRoleChangeActor({ role: "coach", is_owner: true }), true);
  assert.equal(isLoginRoleChangeActor({ role: "owner", is_owner: false }), true);
  assert.equal(isLoginRoleChangeActor({ role: "admin", is_owner: false }), true);
  assert.equal(isLoginRoleChangeActor({ role: "member", is_owner: false }), false);
  assert.equal(isLoginRoleChangeActor({ role: "coach", is_owner: false }), false);
  assert.equal(
    isLoginRoleChangeActor({ role: "superadmin", is_owner: false }),
    false
  );
});

pass("eligible member login can change to coach", () => {
  const decision = decideMemberToCoachRoleChange({
    actorId: ACTOR,
    actorClubId: CLUB,
    actor: { role: "admin", is_owner: false },
    coachClubId: CLUB,
    coachProfileId: TARGET,
    target: eligibleTarget(),
  });
  assert.equal(decision.ok, true);
});

pass("cross-club, self, and unlinked logins are rejected", () => {
  assert.equal(
    decideMemberToCoachRoleChange({
      actorId: ACTOR,
      actorClubId: CLUB,
      actor: { role: "admin", is_owner: false },
      coachClubId: OTHER,
      coachProfileId: TARGET,
      target: eligibleTarget(),
    }).ok,
    false
  );
  assert.equal(
    decideMemberToCoachRoleChange({
      actorId: TARGET,
      actorClubId: CLUB,
      actor: { role: "admin", is_owner: false },
      coachClubId: CLUB,
      coachProfileId: TARGET,
      target: eligibleTarget(),
    }).ok,
    false
  );
  assert.equal(
    decideMemberToCoachRoleChange({
      actorId: ACTOR,
      actorClubId: CLUB,
      actor: { role: "owner", is_owner: true },
      coachClubId: CLUB,
      coachProfileId: null,
      target: eligibleTarget(),
    }).ok,
    false
  );
});

pass("protected and unexpected roles are rejected", () => {
  for (const target of [
    { ...eligibleTarget(), role: "owner" },
    { ...eligibleTarget(), role: "admin" },
    { ...eligibleTarget(), role: "superadmin" },
    { ...eligibleTarget(), role: "coach" },
    { ...eligibleTarget(), role: "parent" },
    { ...eligibleTarget(), is_owner: true, role: "member" },
    { ...eligibleTarget(), coach_access: false },
  ]) {
    assert.equal(
      decideMemberToCoachRoleChange({
        actorId: ACTOR,
        actorClubId: CLUB,
        actor: { role: "admin", is_owner: false },
        coachClubId: CLUB,
        coachProfileId: TARGET,
        target,
      }).ok,
      false
    );
  }
});

pass("member actor cannot change login roles", () => {
  assert.equal(
    decideMemberToCoachRoleChange({
      actorId: ACTOR,
      actorClubId: CLUB,
      actor: { role: "member", is_owner: false },
      coachClubId: CLUB,
      coachProfileId: TARGET,
      target: eligibleTarget(),
    }).ok,
    false
  );
});

pass("C2 grant still preserves member role and revoke still restores it", () => {
  assert.equal(
    nextRoleAfterCoachAccessGrant({
      id: TARGET,
      role: "member",
      is_owner: false,
      club_id: CLUB,
    }),
    "member"
  );
  assert.equal(
    nextRoleAfterCoachAccessRevoke({
      id: TARGET,
      role: "coach",
      is_owner: false,
      club_id: CLUB,
    }),
    "member"
  );
  assert.equal(
    nextRoleAfterCoachAccessGrant({
      id: ACTOR,
      role: "admin",
      is_owner: false,
      club_id: CLUB,
    }),
    "admin"
  );
  assert.equal(
    nextRoleAfterCoachAccessGrant({
      id: ACTOR,
      role: "coach",
      is_owner: true,
      club_id: CLUB,
    }),
    "coach"
  );
});

pass("server action uses the session RPC and never a general role writer", () => {
  const actions = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-identity-actions.ts"),
    "utf8"
  );
  const start = actions.indexOf("export async function changeLoginRoleToCoach");
  const end = actions.indexOf("export async function getCoachIdentityState");
  const body = actions.slice(start, end);
  assert.match(body, /requireClubManager/);
  assert.match(body, /rejectClosedWrites/);
  assert.match(body, /isLoginRoleChangeActor/);
  assert.match(body, /decideMemberToCoachRoleChange/);
  assert.match(body, /getMembersAuthClient/);
  assert.match(body, /change_login_role_member_to_coach/);
  assert.match(body, /p_profile_id/);
  assert.match(body, /profileId/);
  assert.doesNotMatch(body, /getMembersAdminClient\(\)[\s\S]*\.update\(/);
  assert.doesNotMatch(body, /update-role|addCoachAction|upsertMemberProfileRole/);
  assert.doesNotMatch(body, /role:\s*["']admin["']|role:\s*input/);
});

pass("role-change RPC locks the linked profile before the coach", () => {
  const migration = readFileSync(
    resolve("supabase/migrations/20261228010000_coaches_staff_c3c_login_role_v1.sql"),
    "utf8"
  );
  const schema = readFileSync(resolve("schema.sql"), "utf8");
  for (const source of [migration, schema]) {
    const start = source.indexOf(
      "create or replace function public.change_login_role_member_to_coach"
    );
    const body = source.slice(start, source.indexOf("$$;", start));
    const coachRead = body.indexOf("Read the coach link before locking a login");
    const profileLock = body.indexOf("where p.id = p_profile_id");
    const coachLock = body.indexOf("and c.profile_id = p_profile_id");
    assert.ok(coachRead > 0, "coach link is read before any profile lock");
    assert.ok(profileLock > coachRead, "profile lock after coach link check");
    assert.ok(coachLock > profileLock, "coach lock after profile");
    assert.match(body, /for no key update;/);
    assert.doesNotMatch(body, /for update;/);
    assert.doesNotMatch(body, /profile_not_found/);
  }
});

pass("readiness probe uses the signed-in RPC, not service role", () => {
  const schema = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-schema.ts"),
    "utf8"
  );
  const start = schema.indexOf("export async function probeLoginRoleChangeReady");
  const body = schema.slice(start);
  assert.match(body, /getMembersAuthClient/);
  assert.match(body, /auth\.getUser/);
  assert.match(body, /LOGIN_ROLE_CHANGE_RPC/);
  assert.match(body, /00000000-0000-4000-8000-000000000000/);
  assert.doesNotMatch(body, /SUPABASE_SERVICE_ROLE_KEY/);
});

console.log("Coach C3c login role tests complete.");
