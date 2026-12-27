import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { IMPORT_PRODUCTION_WRITES_ENABLED } from "@/app/dashboard/members/import/_lib/types";
import {
  coachInsertKeys,
  coachInsertRow,
  coachSearchOrFilter,
  coachSearchTerm,
  coachesVisibleToClub,
  coachUpdateKeys,
  coachUpdateRow,
  coachEmailTaken,
  COACH_DUPLICATE_EMAIL_MESSAGE,
  interpretCoachSchema,
  parseCoachContact,
  parseCoachEdit,
} from "@/app/dashboard/coaches/_lib/coach-input";
import {
  COACH_MANAGEMENT_PREPARED_MESSAGE,
  COACH_MANAGEMENT_WRITES_ENV,
  decideCoachMutation,
  readCoachManagementWritesEnabled,
} from "@/app/dashboard/coaches/_lib/coach-management-gate";

const CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const COACH = "33333333-3333-4333-8333-333333333333";

const openApi = {
  definitions: {
    coaches: {
      required: ["active", "club_id", "email", "first_name", "id", "last_name"],
      properties: {
        active: { type: "boolean" },
        club_id: { format: "uuid" },
        email: { type: "string" },
        first_name: { type: "string" },
        id: { format: "uuid" },
        last_name: { type: "string" },
        phone: { type: "string" },
        profile_id: { format: "uuid" },
      },
    },
  },
};

const managerCatalog = [
  "coaches_select_managers_same_club",
  "coaches_insert_managers_same_club",
  "coaches_update_managers_same_club",
  "coaches_delete_managers_same_club",
  "can_manage_club",
  "current_profile_club_id",
].join(" ");

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function ready(overrides: Partial<Parameters<typeof decideCoachMutation>[0]> = {}) {
  return decideCoachMutation({
    authenticated: true,
    authorised: true,
    clubId: CLUB,
    writesEnabled: true,
    columnsReady: true,
    rlsVerified: true,
    ...overrides,
  });
}

pass("missing feature gate rejects writes", () => {
  assert.equal(readCoachManagementWritesEnabled({}), false);
  const decision = ready({ writesEnabled: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "writes_disabled");
  }
});

pass("FALSE gate rejects writes", () => {
  assert.equal(
    readCoachManagementWritesEnabled({ [COACH_MANAGEMENT_WRITES_ENV]: "false" }),
    false
  );
});

pass("invalid gate value rejects writes", () => {
  for (const value of ["TRUE", "1", "yes", " true", ""]) {
    assert.equal(
      readCoachManagementWritesEnabled({ [COACH_MANAGEMENT_WRITES_ENV]: value }),
      false
    );
  }
});

pass("exact true enables only the application gate condition", () => {
  assert.equal(
    readCoachManagementWritesEnabled({ [COACH_MANAGEMENT_WRITES_ENV]: "true" }),
    true
  );
  const withoutSchema = ready({ columnsReady: false });
  const withoutRls = ready({ rlsVerified: false });
  assert.equal(withoutSchema.ok, false);
  assert.equal(withoutRls.ok, false);
  assert.equal(ready().ok, true);
});

pass("missing schema blocks writes", () => {
  const decision = ready({ columnsReady: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "schema");
  }
  const interpreted = interpretCoachSchema({
    openApiStatus: 500,
    openApi: null,
    anonStatus: 401,
    policyCatalog: managerCatalog,
  });
  assert.equal(interpreted.columnsReady, false);
  assert.equal(interpreted.rlsVerified, false);
});

pass("unauthenticated user rejected", () => {
  const decision = ready({ authenticated: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "unauthenticated");
  }
});

pass("non-manager rejected", () => {
  const decision = ready({ authorised: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "unauthorised");
  }
});

pass("client club_id rejected", () => {
  const parsed = parseCoachContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      clientClubId: OTHER,
    },
    CLUB
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.equal(parsed.message, "Club is taken from your session.");
  }
});

pass("matching client club_id is ignored", () => {
  const parsed = parseCoachContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      clientClubId: CLUB,
    },
    CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.contact.clubId, CLUB);
  }
});

pass("client profile_id rejected", () => {
  const parsed = parseCoachContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      profileId: COACH,
    },
    CLUB
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.equal(parsed.message, "Profile is not part of a coach contact.");
  }
});

pass("coach creation uses session club", () => {
  const parsed = parseCoachContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
    },
    CLUB
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }
  const row = coachInsertRow(parsed.contact);
  assert.equal(row.club_id, CLUB);
  assert.equal(row.profile_id, null);
  assert.equal(row.active, true);
  assert.deepEqual(Object.keys(row), coachInsertKeys());
});

pass("required names validated", () => {
  const missingFirst = parseCoachContact(
    { firstName: " ", lastName: "Horvat", email: "ana@example.com" },
    CLUB
  );
  const missingLast = parseCoachContact(
    { firstName: "Ana", lastName: "", email: "ana@example.com" },
    CLUB
  );
  assert.equal(missingFirst.ok, false);
  assert.equal(missingLast.ok, false);
});

pass("required email validated", () => {
  const missing = parseCoachContact(
    { firstName: "Ana", lastName: "Horvat", email: "" },
    CLUB
  );
  const invalid = parseCoachContact(
    { firstName: "Ana", lastName: "Horvat", email: "not-an-email" },
    CLUB
  );
  assert.equal(missing.ok, false);
  assert.equal(invalid.ok, false);
});

pass("optional phone accepted", () => {
  const withPhone = parseCoachContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      phone: "091 000 000",
    },
    CLUB
  );
  const withoutPhone = parseCoachContact(
    { firstName: "Ana", lastName: "Horvat", email: "ana@example.com", phone: " " },
    CLUB
  );
  assert.equal(withPhone.ok, true);
  assert.equal(withoutPhone.ok, true);
  if (withPhone.ok && withoutPhone.ok) {
    assert.equal(withPhone.contact.phone, "091 000 000");
    assert.equal(withoutPhone.contact.phone, null);
  }
});

pass("cross-club coach access rejected", () => {
  const visible = coachesVisibleToClub(
    [
      {
        id: COACH,
        clubId: CLUB,
        firstName: "Ana",
        lastName: "Horvat",
        email: "ana@example.com",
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
      },
      {
        id: OTHER,
        clubId: OTHER,
        firstName: "Ivo",
        lastName: "Ivic",
        email: "ivo@example.com",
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
      },
    ],
    CLUB
  );
  assert.equal(visible.length, 1);
  assert.equal(visible[0]?.clubId, CLUB);
  assert.equal(coachSearchOrFilter("a,b"), null);
});

pass("repeated search query uses the first string", () => {
  assert.equal(coachSearchTerm(["Ana", "Ivo"]), "Ana");
  assert.equal(coachSearchTerm([1, "Ana"]), "Ana");
  assert.equal(coachSearchTerm(undefined), "");
  assert.match(coachSearchOrFilter(["Ana"]) ?? "", /Ana/);
  assert.equal(coachSearchOrFilter(["a,b"]), null);
});

pass("edit does not modify club_id or profile_id", () => {
  const parsed = parseCoachEdit(
    {
      coachId: COACH,
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      phone: "",
      active: false,
      clientClubId: CLUB,
      profileId: "",
    },
    CLUB
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }
  const row = coachUpdateRow(parsed.contact);
  assert.deepEqual(Object.keys(row), coachUpdateKeys());
  assert.equal("club_id" in row, false);
  assert.equal("profile_id" in row, false);
  assert.equal(row.active, false);
});

pass("active status changes only when authorised", () => {
  const blocked = ready({ authorised: false });
  assert.equal(blocked.ok, false);
  const parsed = parseCoachEdit(
    {
      coachId: COACH,
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      active: "true",
    },
    CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(coachUpdateRow(parsed.contact).active, true);
  }
});

pass("failed save displays an error", () => {
  const actions = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-management-actions.ts"),
    "utf8"
  );
  const form = readFileSync(
    resolve("app/dashboard/coaches/_components/CoachContactForm.tsx"),
    "utf8"
  );
  assert.match(actions, /Could not save this coach\./);
  assert.match(form, /Could not save this coach\./);
  assert.match(form, /result\.message/);
});

pass("no auth user, profile, invitation, or email is created", () => {
  const actions = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-management-actions.ts"),
    "utf8"
  );
  assert.doesNotMatch(actions, /auth\.admin|createUser|inviteUser|nodemailer|create-coach/);
  assert.match(actions, /from\("profiles"\)/);
  assert.match(actions, /coach_access/);
  const row = coachInsertRow({
    clubId: CLUB,
    firstName: "Ana",
    lastName: "Horvat",
    email: "ana@example.com",
    phone: null,
    active: true,
  });
  assert.equal(row.profile_id, null);
});

pass("existing coach session workflow stays exclusive", () => {
  const gate = readFileSync(resolve("app/dashboard/_lib/coach-gate.ts"), "utf8");
  const sessions = readFileSync(
    resolve("app/dashboard/training-sessions/_lib/actions.ts"),
    "utf8"
  );
  assert.match(gate, /hasCoachCapability/);
  assert.match(sessions, /assign_training_session_coach/);
  assert.doesNotMatch(
    readFileSync(resolve("app/dashboard/coaches/_lib/coach-management-actions.ts"), "utf8"),
    /my-training-sessions|assign_training_session_coach/
  );
});

pass("owner plus coach permissions stay unchanged", () => {
  const shared = readFileSync(
    resolve("app/dashboard/_lib/authz-shared.ts"),
    "utf8"
  );
  assert.match(shared, /is_owner/);
  assert.match(shared, /hasCoachCapability/);
  assert.match(
    readFileSync(resolve("app/dashboard/_lib/coach-gate.ts"), "utf8"),
    /hasCoachCapability/
  );
  assert.doesNotMatch(
    readFileSync(resolve("app/dashboard/_lib/coach-gate.ts"), "utf8"),
    /access\.canManageClub/
  );
});

pass("members import write gates remain false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  const types = readFileSync(
    resolve("app/dashboard/members/import/_lib/types.ts"),
    "utf8"
  );
  const draft = readFileSync(
    resolve("docs/migrations/members-import-1-6-bulk-rpc-draft.sql"),
    "utf8"
  );
  assert.match(types, /export const IMPORT_PRODUCTION_WRITES_ENABLED = false;/);
  assert.match(draft, /writes_enabled boolean not null default false/);
});

pass("parent management writes remain disabled by default", () => {
  const gate = readFileSync(
    resolve("app/dashboard/parents/_lib/parent-management-gate.ts"),
    "utf8"
  );
  assert.match(gate, /PARENT_MANAGEMENT_WRITES_ENABLED/);
  assert.match(gate, /=== "true"/);
  assert.doesNotMatch(gate, /COACH_MANAGEMENT_WRITES_ENABLED/);
});

pass("production without verified RLS remains fail-closed", () => {
  const interpreted = interpretCoachSchema({
    openApiStatus: 200,
    openApi,
    anonStatus: 401,
    policyCatalog: null,
  });
  assert.equal(interpreted.columnsReady, true);
  assert.equal(interpreted.rlsVerified, false);
  const decision = ready({ rlsVerified: interpreted.rlsVerified });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "rls");
  }
  const verified = interpretCoachSchema({
    openApiStatus: 200,
    openApi,
    anonStatus: 401,
    policyCatalog: managerCatalog,
  });
  assert.equal(verified.rlsVerified, true);
  const openCatalog = interpretCoachSchema({
    openApiStatus: 200,
    openApi,
    anonStatus: 401,
    policyCatalog: `${managerCatalog} true`,
  });
  assert.equal(openCatalog.rlsVerified, false);
  const probe = readFileSync(
    resolve("app/dashboard/coaches/_lib/coach-schema.ts"),
    "utf8"
  );
  assert.match(probe, /coach_directory_rls_catalog/);
  assert.match(probe, /policyCatalog/);
  assert.doesNotMatch(probe, /schema\.sql/);
  assert.doesNotMatch(probe, /from\("coaches"\)/);
});

pass("invalid phone and duplicate email are rejected without merging", () => {
  const badPhone = parseCoachContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      phone: "abc",
    },
    CLUB
  );
  assert.equal(badPhone.ok, false);
  assert.equal(
    coachEmailTaken("Ana@Example.com", [
      { id: COACH, email: "ana@example.com" },
    ]),
    true
  );
  assert.match(COACH_DUPLICATE_EMAIL_MESSAGE, /already exists/);
});

pass("prepared message is exact", () => {
  assert.equal(
    COACH_MANAGEMENT_PREPARED_MESSAGE,
    "Coach management is being prepared and is not yet available."
  );
});

console.log("Coach management tests complete.");
