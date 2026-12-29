import assert from "node:assert/strict";

import {
  allowsClubManagerAccess,
  isClubManagerProfile,
  isClubOwnerProfile,
  navKeysForAccess,
} from "@/app/dashboard/_lib/authz-shared";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("owner is club manager", () => {
  assert.equal(isClubManagerProfile({ role: "parent", is_owner: true }), true);
});

pass("admin/superadmin/owner roles are managers", () => {
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(
    isClubManagerProfile({ role: "superadmin", is_owner: false }),
    true
  );
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: false }), true);
});

pass("club owner signals are is_owner or role owner", () => {
  assert.equal(isClubOwnerProfile({ role: "admin", is_owner: true }), true);
  assert.equal(isClubOwnerProfile({ role: "owner", is_owner: false }), true);
  assert.equal(isClubOwnerProfile({ role: "parent", is_owner: true }), true);
  assert.equal(isClubOwnerProfile({ role: "admin", is_owner: false }), false);
  assert.equal(isClubOwnerProfile({ role: "superadmin", is_owner: false }), false);
  assert.equal(isClubOwnerProfile({ role: "coach", is_owner: false }), false);
});

pass("coach/parent/member are not managers", () => {
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "parent", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
});

pass("manager nav includes coaches and attendance", () => {
  const keys = navKeysForAccess({ canManageClub: true, role: "admin" });
  assert.ok(keys.includes("coaches"));
  assert.ok(keys.includes("attendance"));
  assert.ok(keys.includes("training-sessions"));
  assert.ok(keys.includes("payments"));
  assert.ok(keys.includes("communications"));
  assert.ok(keys.includes("settings"));
  assert.ok(!keys.includes("access"));
});

pass("coach nav includes my training sessions", () => {
  const keys = navKeysForAccess({ canManageClub: false, role: "coach" });
  assert.deepEqual(keys, [
    "my-training-sessions",
    "access",
    "logout",
  ]);
  assert.ok(!keys.includes("my-work-hours" as never));
});

pass("owner plus coach keeps manager nav and adds my training sessions", () => {
  const keys = navKeysForAccess({
    canManageClub: true,
    role: "owner",
    coachAccess: true,
  });
  assert.ok(keys.includes("dashboard"));
  assert.ok(keys.includes("coaches"));
  assert.ok(keys.includes("communications"));
  assert.ok(keys.includes("my-training-sessions"));
  assert.ok(!keys.includes("my-work-hours" as never));
});

pass("owner without coach access does not get my training sessions", () => {
  const keys = navKeysForAccess({
    canManageClub: true,
    role: "owner",
    coachAccess: false,
  });
  assert.ok(!keys.includes("my-training-sessions"));
});

pass("parent/member nav excludes manager modules", () => {
  for (const role of ["parent", "member"]) {
    const keys = navKeysForAccess({ canManageClub: false, role });
    assert.ok(!keys.includes("coaches"));
    assert.ok(!keys.includes("payments"));
    assert.ok(!keys.includes("communications"));
    assert.ok(!keys.includes("members"));
    assert.ok(!keys.includes("training-sessions"));
    assert.ok(keys.includes("access"));
    assert.ok(keys.includes("logout"));
  }
});

pass("coach nav excludes manager attendance and training-sessions modules", () => {
  const keys = navKeysForAccess({ canManageClub: false, role: "coach" });
  assert.ok(keys.includes("my-training-sessions"));
  assert.ok(!keys.includes("my-work-hours" as never));
  assert.ok(!keys.includes("attendance"));
  assert.ok(!keys.includes("training-sessions"));
  assert.ok(!keys.includes("coaches"));
  assert.ok(!keys.includes("payments"));
  assert.ok(!keys.includes("communications"));
});

pass("manager without club is still allowed by role gate", () => {
  assert.equal(
    allowsClubManagerAccess({
      profile: { id: "p1", role: "admin", is_owner: false, club_id: null },
      canManageClub: true,
    }),
    true
  );
});

pass("non-manager and missing profile are denied by role gate", () => {
  assert.equal(
    allowsClubManagerAccess({ profile: null, canManageClub: false }),
    false
  );
  assert.equal(
    allowsClubManagerAccess({
      profile: { id: "p2", role: "coach", is_owner: false, club_id: "c1" },
      canManageClub: false,
    }),
    false
  );
});

console.log("Coach security authz helper tests complete.");
