/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-create.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  decideParentCreateDuplicates,
  matchParentCreateDuplicates,
  PARENT_EMAIL_EXISTS_MESSAGE,
  PARENT_PHONE_CONFIRM_MESSAGE,
  sharedPhoneConfirmationAccepted,
} from "./parent-create-duplicates";
import {
  PARENT_CREATION_UNAVAILABLE_MESSAGE,
  decideParentMutation,
  readParentManagementWritesEnabled,
} from "./parent-management-gate";
import {
  activeParentLimitReached,
  parseParentContact,
} from "./parent-input";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const SESSION_CLUB = "11111111-1111-4111-8111-111111111111";

const existing = [
  {
    id: 10,
    firstName: "Iva",
    lastName: "Horvat",
    email: "iva@example.com",
    phone: "0911111111",
  },
  {
    id: 11,
    firstName: "Marko",
    lastName: "Kovač",
    email: null,
    phone: "+385 91 111 1111",
  },
];

pass("valid parent names are accepted after trim", () => {
  const parsed = parseParentContact(
    { firstName: "  Ana  ", lastName: " Horvat ", email: "", phone: "" },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.contact.firstName, "Ana");
    assert.equal(parsed.contact.lastName, "Horvat");
    assert.equal(parsed.contact.email, null);
  }
});

pass("missing first name is rejected", () => {
  const parsed = parseParentContact(
    { firstName: "  ", lastName: "Horvat" },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.equal(parsed.message, "First name is required.");
});

pass("missing last name is rejected", () => {
  const parsed = parseParentContact(
    { firstName: "Ana", lastName: "" },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.equal(parsed.message, "Last name is required.");
});

pass("invalid email is rejected", () => {
  const parsed = parseParentContact(
    { firstName: "Ana", lastName: "Horvat", email: "not-an-email" },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, false);
});

pass("Croatian characters are preserved", () => {
  const parsed = parseParentContact(
    {
      firstName: "Šime",
      lastName: "Đurić",
      email: "sime.djuric@example.hr",
      phone: "+385 91 222 333",
    },
    SESSION_CLUB
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.contact.firstName, "Šime");
    assert.equal(parsed.contact.lastName, "Đurić");
    assert.equal(parsed.contact.phone, "+385 91 222 333");
  }
});

pass("duplicate email matches inside the club and does not use the name", () => {
  const match = matchParentCreateDuplicates(
    { email: "IVA@example.com", phone: null },
    existing
  );
  assert.equal(match.kind, "existing");
  const decision = decideParentCreateDuplicates({ match });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.message, PARENT_EMAIL_EXISTS_MESSAGE);
    assert.equal(decision.existingParentId, 10);
  }
});

pass("duplicate phone is a possible duplicate, not an automatic merge", () => {
  const match = matchParentCreateDuplicates(
    { email: null, phone: "091 111 1111" },
    existing
  );
  assert.equal(match.kind, "possible_duplicate");
  assert.equal(match.phoneMatches.length, 2);
  const blocked = decideParentCreateDuplicates({ match });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.message, PARENT_PHONE_CONFIRM_MESSAGE);
  }
});

pass("shared family phone can be confirmed without merging by name", () => {
  const match = matchParentCreateDuplicates(
    { email: "nova@example.com", phone: "+385911111111" },
    existing
  );
  assert.equal(match.kind, "possible_duplicate");
  assert.equal(
    decideParentCreateDuplicates({ match, sharedPhoneConfirmed: true }).ok,
    true
  );
});

pass("shared phone confirmation is tied to the submitted phone", () => {
  assert.equal(
    sharedPhoneConfirmationAccepted({
      phone: "091 111 1111",
      sharedPhoneConfirmed: true,
      sharedPhoneConfirmedPhone: "+385 91 111 1111",
    }),
    true
  );
  assert.equal(
    sharedPhoneConfirmationAccepted({
      phone: "091 222 2222",
      sharedPhoneConfirmed: true,
      sharedPhoneConfirmedPhone: "091 111 1111",
    }),
    false
  );
  assert.equal(
    sharedPhoneConfirmationAccepted({
      phone: "091 111 1111",
      sharedPhoneConfirmed: true,
    }),
    false
  );
});

pass("same name alone does not match an existing parent", () => {
  const match = matchParentCreateDuplicates(
    { email: null, phone: null },
    existing
  );
  assert.equal(match.kind, "new");
});

pass("two-parent limit stays at 2", () => {
  assert.equal(activeParentLimitReached(2), true);
  assert.equal(activeParentLimitReached(1), false);
});

pass("closed write gate rejects creation", () => {
  assert.equal(readParentManagementWritesEnabled({}), false);
  const decision = decideParentMutation({
    authenticated: true,
    authorised: true,
    clubId: SESSION_CLUB,
    writesEnabled: false,
    schemaReady: true,
  });
  assert.equal(decision.ok, false);
  assert.equal(
    PARENT_CREATION_UNAVAILABLE_MESSAGE,
    "Parent creation is temporarily unavailable."
  );
});

pass("unauthorised user cannot mutate parents", () => {
  const decision = decideParentMutation({
    authenticated: true,
    authorised: false,
    clubId: SESSION_CLUB,
    writesEnabled: true,
    schemaReady: true,
  });
  assert.equal(decision.ok, false);
});

pass("create actions check the write gate before insert or RPC", () => {
  const actions = readFileSync(
    "app/dashboard/parents/_lib/parent-management-actions.ts",
    "utf8"
  );
  const create = actions.slice(actions.indexOf("export async function createParentContact"));
  const createAndLink = actions.slice(
    actions.indexOf("export async function createParentAndLink"),
    actions.indexOf("export async function previewParentCreateDuplicates")
  );
  assert.ok(create.indexOf("rejectClosedWrites") < create.indexOf(".insert("));
  assert.ok(createAndLink.indexOf("rejectClosedWrites") < createAndLink.indexOf(".rpc("));
  assert.match(create, /PARENT_CREATION_UNAVAILABLE_MESSAGE|creation: true/);
  assert.match(create, /rejectDuplicateCreate/);
  assert.match(createAndLink, /rejectDuplicateCreate/);
  assert.match(create, /sharedPhoneConfirmedPhone/);
  assert.match(createAndLink, /sharedPhoneConfirmedPhone/);
  assert.doesNotMatch(create, /NEXT_PUBLIC_PARENT_MANAGEMENT/);
  const candidates = actions.slice(
    actions.indexOf("async function loadClubParentCandidates"),
    actions.indexOf("async function rejectDuplicateCreate")
  );
  assert.match(candidates, /QUERY_PAGE_SIZE|\.range\(/);
  assert.match(candidates, /\.order\("id"/);
});

pass("add parent form stays usable when writes are closed", () => {
  const form = readFileSync(
    "app/dashboard/parents/_components/ParentCreateForm.tsx",
    "utf8"
  );
  assert.match(form, /PARENT_CREATION_UNAVAILABLE_MESSAGE/);
  assert.match(form, /Save Parent/);
  assert.match(form, /disabled=\{!canWrite \|\| formLocked\}/);
  assert.match(form, /formLocked = busy \|\| isPending \|\| savedParentId !== null/);
  assert.match(form, /Use existing profile/);
  assert.match(form, /shared family phone/);
  assert.match(form, /parseParentContact/);
  assert.match(form, /resetDuplicateState/);
  assert.match(form, /previewParentCreateChildren/);
  assert.match(form, /Open saved parent profile/);
  assert.match(form, /createdParentId/);
  assert.match(form, /Unable to link parent/);
  assert.match(form, /if \(savedParentId\)/);
  assert.doesNotMatch(form, /router\.push\(`\/dashboard\/parents\/\$\{created\.parentId\}`\);\s*return;/);
  assert.doesNotMatch(form, /disabled=\{!canWrite \|\| isPending\}[\s\S]*First Name/);
});

console.log("\nAll parent create checks passed.");
