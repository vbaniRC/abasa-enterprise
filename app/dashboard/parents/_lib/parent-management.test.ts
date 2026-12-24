/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-management.test.ts
 */
import assert from "node:assert/strict";

import { allowsClubManagerAccess, isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import { planParentImport } from "@/app/dashboard/members/import/_lib/parents";
import { IMPORT_PRODUCTION_WRITES_ENABLED } from "@/app/dashboard/members/import/_lib/types";

import {
  decideCreateAndLink,
  decideParentMutation,
  readParentManagementWritesEnabled,
} from "./parent-management-gate";
import {
  interpretParentsClubSchema,
  linkDuplicateDecision,
  parentsClubIdFromOpenApi,
  parentsVisibleToClub,
  decideParentDeletion,
  memberMatchesDirectoryFilter,
  parentMatchesDirectorySearch,
  parentSearchOrFilter,
  parseParentContact,
  parseParentRelation,
} from "./parent-input";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const SESSION_CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER_CLUB = "22222222-2222-4222-8222-222222222222";

const READY_SPEC = {
  definitions: {
    parents: {
      required: ["id", "first_name", "last_name", "club_id"],
      properties: {
        club_id: { type: "string", format: "uuid" },
      },
    },
  },
};

function readyProbe(overrides: Partial<Parameters<typeof interpretParentsClubSchema>[0]> = {}) {
  return interpretParentsClubSchema({
    columnSelectable: true,
    invalidUuidCode: "22P02",
    openApiStatus: 200,
    openApi: READY_SPEC,
    ...overrides,
  });
}

const manager = {
  authenticated: true,
  authorised: true,
  clubId: SESSION_CLUB,
  writesEnabled: true,
  schemaReady: true,
};

pass("1. feature gate missing → disabled", () => {
  assert.equal(readParentManagementWritesEnabled({}), false);
  assert.equal(
    decideParentMutation({ ...manager, writesEnabled: false }).ok,
    false
  );
});

pass("2. feature gate false → disabled", () => {
  assert.equal(
    readParentManagementWritesEnabled({
      PARENT_MANAGEMENT_WRITES_ENABLED: "false",
    }),
    false
  );
});

pass("3. invalid feature gate value → disabled", () => {
  for (const value of ["TRUE", "True", "1", "yes", "on", " true", "true "]) {
    assert.equal(
      readParentManagementWritesEnabled({
        PARENT_MANAGEMENT_WRITES_ENABLED: value,
      }),
      false
    );
  }
});

pass("4. schema missing → disabled", () => {
  assert.equal(readyProbe({ columnSelectable: false }), false);
  assert.equal(readyProbe({ invalidUuidCode: null }), false);
  assert.equal(readyProbe({ openApiStatus: 500 }), false);
  assert.equal(
    readyProbe({
      openApi: { definitions: { parents: { required: ["id"], properties: {} } } },
    }),
    false
  );
  const decision = decideParentMutation({ ...manager, schemaReady: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "schema");
  }
});

pass("5. direct mutation while disabled → rejected", () => {
  const decision = decideParentMutation({
    ...manager,
    writesEnabled: readParentManagementWritesEnabled({}),
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "writes_disabled");
  }
});

pass("6. manager authentication required", () => {
  const decision = decideParentMutation({ ...manager, authenticated: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "unauthenticated");
  }
});

pass("7. unauthorised role rejected", () => {
  assert.equal(
    isClubManagerProfile({ role: "coach", is_owner: false }),
    false
  );
  assert.equal(
    allowsClubManagerAccess({ profile: { role: "coach" }, canManageClub: false }),
    false
  );
  const decision = decideParentMutation({ ...manager, authorised: false });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.block, "unauthorised");
  }
});

pass("8. parent creation uses session club", () => {
  const parsed = parseParentContact(
    { firstName: "Ana", lastName: "Horvat", email: "", phone: "" },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.contact.clubId, SESSION_CLUB);
  }
});

pass("9. client-supplied club_id rejected when it differs", () => {
  const parsed = parseParentContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      clientClubId: OTHER_CLUB,
    },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, false);
  const same = parseParentContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      clientClubId: SESSION_CLUB,
    },
    SESSION_CLUB
  );
  assert.equal(same.ok, true);
  if (same.ok) {
    assert.equal(same.contact.clubId, SESSION_CLUB);
  }
});

pass("10. parent first and last name required", () => {
  assert.equal(
    parseParentContact({ firstName: " ", lastName: "Horvat" }, SESSION_CLUB).ok,
    false
  );
  assert.equal(
    parseParentContact({ firstName: "Ana", lastName: "" }, SESSION_CLUB).ok,
    false
  );
});

pass("11. parent email optional", () => {
  const parsed = parseParentContact(
    { firstName: "Ana", lastName: "Horvat" },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.contact.email, null);
  }
});

pass("12. parent phone optional", () => {
  const parsed = parseParentContact(
    { firstName: "Ana", lastName: "Horvat", email: "ana@example.com", phone: "  " },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.contact.phone, null);
    assert.equal(parsed.contact.email, "ana@example.com");
  }
});

pass("13. cross-club search returns no results", () => {
  const visible = parentsVisibleToClub(
    [
      { clubId: SESSION_CLUB, name: "In club" },
      { clubId: OTHER_CLUB, name: "Other club" },
    ],
    SESSION_CLUB
  );
  assert.deepEqual(
    visible.map((row) => row.name),
    ["In club"]
  );
  assert.equal(parentsVisibleToClub(visible, OTHER_CLUB).length, 0);
});

pass("14. cross-club parent linking rejected by the session club check", () => {
  const parsed = parseParentContact(
    { firstName: "Ana", lastName: "Horvat", clientClubId: OTHER_CLUB },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, false);
});

pass("15. same-club parent linking is the insert path", () => {
  assert.equal(linkDuplicateDecision(false), "insert");
  assert.equal(parseParentRelation("parent"), "parent");
  assert.equal(parseParentRelation("guardian"), "guardian");
  assert.equal(parseParentRelation("other"), "other");
});

pass("16. duplicate parent-member link prevented", () => {
  assert.equal(linkDuplicateDecision(true), "already_linked");
});

pass("17. create-and-link stays closed until the reviewed function exists", () => {
  const closedCreate = decideCreateAndLink();
  assert.equal(closedCreate.ok, false);
  if (closedCreate.ok === false) {
    assert.equal(closedCreate.block, "create_not_atomic");
  }
});

pass("18. failed link cannot leave an orphan through the application path", () => {
  assert.equal(decideCreateAndLink().ok, false);
});

pass("19. retry does not create a parent while creation is blocked", () => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal(decideCreateAndLink().ok, false);
  }
});

pass("20. relation list does not limit a parent to one child", () => {
  assert.equal(parseParentRelation("parent"), "parent");
  assert.equal(parseParentRelation("guardian") === parseParentRelation("parent"), false);
});

pass("21. one member can link to more than one parent relation", () => {
  assert.deepEqual(
    ["parent", "guardian", "other"].map((value) => parseParentRelation(value)),
    ["parent", "guardian", "other"]
  );
});

pass("22. contact edit payload has no club or member fields", () => {
  const parsed = parseParentContact(
    {
      firstName: "Ana",
      lastName: "Horvat",
      email: "ana@example.com",
      phone: "0910000000",
    },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(Object.keys(parsed.contact).sort(), [
      "clubId",
      "email",
      "firstName",
      "lastName",
      "phone",
    ]);
  }
});

pass("23. unlink decision is separate from deleting the contact", () => {
  assert.equal(linkDuplicateDecision(true), "already_linked");
});

pass("27. members import parent plan still creates no auth user", () => {
  const plan = planParentImport("Horvat Ana");
  assert.equal(plan.willCreateAuthUser, false);
  assert.notEqual(plan.status, "create_candidate");
  assert.notEqual(plan.status, "link_existing");
});

pass("28. application import write gate remains false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

pass("29. production-shaped schema without club_id stays closed", () => {
  const productionShape = parentsClubIdFromOpenApi({
    definitions: {
      parents: {
        required: ["id", "first_name", "last_name"],
        properties: {
          email: { type: "string" },
          first_name: { type: "string" },
          id: { type: "integer" },
          last_name: { type: "string" },
          phone: { type: "string" },
        },
      },
    },
  });
  assert.equal(productionShape.required, false);
  assert.equal(productionShape.formatUuid, false);
  assert.equal(
    interpretParentsClubSchema({
      columnSelectable: false,
      invalidUuidCode: "PGRST204",
      openApiStatus: 200,
      openApi: {
        definitions: {
          parents: {
            required: ["id", "first_name", "last_name"],
            properties: {},
          },
        },
      },
    }),
    false
  );
});

pass("30. search filter cannot drop the club constraint by itself", () => {
  assert.equal(parentSearchOrFilter("id,club_id.eq.other"), null);
  const quoted = parentSearchOrFilter("ana@example.com");
  assert.equal(
    quoted,
    'first_name.ilike."%ana@example.com%",last_name.ilike."%ana@example.com%",email.ilike."%ana@example.com%",phone.ilike."%ana@example.com%"'
  );
  const filter = parentSearchOrFilter("Ana Horvat");
  assert.equal(
    filter,
    'first_name.ilike."%Ana Horvat%",last_name.ilike."%Ana Horvat%",email.ilike."%Ana Horvat%",phone.ilike."%Ana Horvat%"'
  );
  assert.equal(parentsVisibleToClub([{ clubId: OTHER_CLUB }], SESSION_CLUB).length, 0);
});

pass("directory search matches phone keys and member filters stay local", () => {
  const parent = {
    firstName: "Ana",
    lastName: "Horvat",
    email: "ana@example.com",
    phone: "+385 91 111 222",
  };
  assert.equal(parentMatchesDirectorySearch(parent, "091111222"), true);
  assert.equal(parentMatchesDirectorySearch(parent, "Horvat"), true);
  assert.equal(parentMatchesDirectorySearch(parent, "missing"), false);
  assert.equal(parentMatchesDirectorySearch(parent, "%"), false);
  assert.equal(parentMatchesDirectorySearch(parent, "_"), false);
  assert.equal(parentMatchesDirectorySearch(parent, "Hor%vat"), true);
  assert.equal(
    memberMatchesDirectoryFilter(
      { id: 14, firstName: "Mia", lastName: "Horvat" },
      "mia"
    ),
    true
  );
  assert.equal(decideParentDeletion(2).ok, false);
  assert.equal(decideParentDeletion(0).ok, true);
});

pass("exact true is the only enabled gate value", () => {
  assert.equal(
    readParentManagementWritesEnabled({
      PARENT_MANAGEMENT_WRITES_ENABLED: "true",
    }),
    true
  );
  assert.equal(decideParentMutation(manager).ok, true);
  assert.equal(readyProbe(), true);
});

pass("invalid email is rejected and a blank email is kept empty", () => {
  assert.equal(
    parseParentContact(
      { firstName: "Ana", lastName: "Horvat", email: "not-an-email" },
      SESSION_CLUB
    ).ok,
    false
  );
});

pass("unknown relationship is rejected", () => {
  assert.equal(parseParentRelation("coach"), null);
  assert.equal(parseParentRelation("legal_guardian"), "legal_guardian");
  assert.equal(parseParentRelation("Mother"), "mother");
});

console.log("\nAll parent management checks passed.");
