import assert from "node:assert/strict";
import test from "node:test";

import {
  coachActivityLabel,
  loginLinkLabel,
  memberLinkLabel,
} from "./coach-identity";
import {
  coachAssignmentLabels,
  coachMatchesSearch,
  coachesDirectoryHref,
  filterCoachDirectory,
  parseCoachDirectoryFilters,
  resolveCoachAssignments,
  sanitizeCoachDirectoryFilters,
} from "./coach-directory";
import type { CoachDirectoryRow } from "./coach-input";

const PROGRAM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const COACH = "33333333-3333-4333-8333-333333333333";
const LINKED = "44444444-4444-4444-8444-444444444444";
const PROFILE = "55555555-5555-4555-8555-555555555555";

function row(
  overrides: Partial<CoachDirectoryRow> & Pick<CoachDirectoryRow, "id" | "firstName" | "lastName">
): CoachDirectoryRow {
  return {
    clubId: "11111111-1111-4111-8111-111111111111",
    email: "coach@example.com",
    phone: null,
    active: true,
    linkedLogin: false,
    linkedMember: false,
    coachAccess: false,
    photoUrl: null,
    photoSource: "none",
    programIds: [],
    groupIds: [],
    programsLabel: "No linked login",
    groupsLabel: "No linked login",
    ...overrides,
  };
}

test("search matches first, last, full name, email, and Croatian characters", () => {
  const coach = {
    firstName: "Šime",
    lastName: "Đurić",
    email: "sime.djuric@example.test",
  };
  assert.equal(coachMatchesSearch(coach, "sime"), true);
  assert.equal(coachMatchesSearch(coach, "Đurić"), true);
  assert.equal(coachMatchesSearch(coach, "djuric"), true);
  assert.equal(coachMatchesSearch(coach, "Šime Đurić"), true);
  assert.equal(coachMatchesSearch(coach, "Đurić Šime"), true);
  assert.equal(coachMatchesSearch(coach, "SIME.DJURIC"), true);
  assert.equal(coachMatchesSearch(coach, "Š"), true);
  assert.equal(coachMatchesSearch(coach, "č"), true);
  assert.equal(coachMatchesSearch(coach, "Horvat"), false);
  assert.equal(
    coachMatchesSearch(
      { firstName: "Ana", lastName: "Horvat", email: "ana@example.test" },
      "č"
    ),
    false
  );

  const robert = {
    firstName: "Robert",
    lastName: "Crevatini",
    email: "robert@example-club.hr",
  };
  assert.equal(coachMatchesSearch(robert, "Robert"), true);
  assert.equal(coachMatchesSearch(robert, "Crevatini"), true);
  assert.equal(coachMatchesSearch(robert, "Robert Crevatini"), true);
  assert.equal(coachMatchesSearch(robert, "crev"), true);
  assert.equal(coachMatchesSearch({ ...robert, lastName: "Čorić" }, "Č"), true);
  assert.equal(coachMatchesSearch({ ...robert, lastName: "Šarić" }, "Š"), true);
  assert.equal(coachMatchesSearch({ ...robert, lastName: "Župan" }, "Ž"), true);
  assert.equal(coachMatchesSearch(robert, "Ž"), false);
  assert.equal(coachMatchesSearch(robert, "Š"), false);
  assert.equal(
    coachMatchesSearch(
      { firstName: "Šime", lastName: "Babić", email: "sime@example.test" },
      "Š"
    ),
    true
  );
});

test("status, program, and group filters combine", () => {
  const coaches = [
    row({
      id: COACH,
      firstName: "Ana",
      lastName: "Horvat",
      active: true,
      linkedLogin: true,
      programIds: [PROGRAM],
      groupIds: [GROUP],
      programsLabel: "Judo",
      groupsLabel: "U12",
    }),
    row({
      id: LINKED,
      firstName: "Ivo",
      lastName: "Ivic",
      email: "ivo@example.com",
      active: false,
      linkedLogin: true,
      programIds: [PROGRAM],
      groupIds: [OTHER_GROUP],
      programsLabel: "Judo",
      groupsLabel: "U16",
    }),
  ];

  const filtered = filterCoachDirectory(coaches, {
    search: "ana",
    status: "active",
    program: PROGRAM,
    group: GROUP,
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]?.id, COACH);

  const inactive = filterCoachDirectory(coaches, {
    search: "",
    status: "inactive",
    program: PROGRAM,
    group: "",
  });
  assert.equal(inactive.length, 1);
  assert.equal(inactive[0]?.id, LINKED);
});

test("unlinked contacts stay distinct from unassigned linked coaches", () => {
  assert.deepEqual(
    coachAssignmentLabels({
      linkedLogin: false,
      programNames: [],
      groupNames: [],
    }),
    { programsLabel: "No linked login", groupsLabel: "No linked login" }
  );
  assert.deepEqual(
    coachAssignmentLabels({
      linkedLogin: true,
      programNames: [],
      groupNames: [],
    }),
    { programsLabel: "Unassigned", groupsLabel: "Unassigned" }
  );
});

test("session assignments use verified profile_id links only", () => {
  const resolved = resolveCoachAssignments({
    coaches: [
      { id: COACH, profileId: null },
      { id: LINKED, profileId: PROFILE },
    ],
    programs: [{ id: PROGRAM, name: "Judo" }],
    groups: [
      { id: GROUP, name: "U12", programId: PROGRAM },
      { id: OTHER_GROUP, name: "U16", programId: PROGRAM },
    ],
    scheduleAssignments: [{ coachId: COACH, groupId: GROUP }],
    sessionAssignments: [{ profileId: PROFILE, groupId: OTHER_GROUP }],
  });

  assert.deepEqual(resolved.get(COACH)?.groupIds, [GROUP]);
  assert.equal(resolved.get(COACH)?.linkedLogin, false);
  assert.deepEqual(resolved.get(LINKED)?.groupIds, [OTHER_GROUP]);
  assert.equal(resolved.get(LINKED)?.programsLabel, "Judo");
});

test("email matches never create an assignment", () => {
  const resolved = resolveCoachAssignments({
    coaches: [{ id: COACH, profileId: null }],
    programs: [{ id: PROGRAM, name: "Judo" }],
    groups: [{ id: GROUP, name: "U12", programId: PROGRAM }],
    scheduleAssignments: [],
    sessionAssignments: [{ profileId: PROFILE, groupId: GROUP }],
  });
  assert.deepEqual(resolved.get(COACH)?.groupIds, []);
  assert.equal(resolved.get(COACH)?.groupsLabel, "No linked login");
});

test("invalid program and group filters are dropped", () => {
  const parsed = parseCoachDirectoryFilters({
    q: "Ana",
    status: "active",
    program: "not-a-uuid",
    group: GROUP,
  });
  assert.equal(parsed.program, "");
  const sanitized = sanitizeCoachDirectoryFilters(
    { ...parsed, program: PROGRAM, group: OTHER_GROUP },
    [{ id: PROGRAM, name: "Judo" }],
    [{ id: GROUP, name: "U12", programId: PROGRAM }]
  );
  assert.equal(sanitized.group, "");
  assert.equal(
    coachesDirectoryHref({
      search: "Ana",
      status: "active",
      program: PROGRAM,
      group: GROUP,
    }),
    `/dashboard/coaches?q=Ana&status=active&program=${PROGRAM}&group=${GROUP}`
  );
});

test("directory identity labels use explicit link and active values", () => {
  assert.equal(memberLinkLabel(true), "Member linked");
  assert.equal(memberLinkLabel(false), "Not linked");
  assert.equal(loginLinkLabel(true), "Login linked");
  assert.equal(loginLinkLabel(false), "No login linked");
  assert.equal(coachActivityLabel(true), "Active");
  assert.equal(coachActivityLabel(false), "Inactive");
});

test("empty filter results stay empty", () => {
  const filtered = filterCoachDirectory(
    [
      row({
        id: COACH,
        firstName: "Ana",
        lastName: "Horvat",
      }),
    ],
    { search: "nobody", status: "all", program: "", group: "" }
  );
  assert.equal(filtered.length, 0);
});
