/**
 * Run: npx --yes tsx app/dashboard/parents/_lib/parent-management-security.contract.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const actions = read("app/dashboard/parents/_lib/parent-management-actions.ts");
const memberActions = read("app/dashboard/members/_lib/member-parents-actions.ts");
const schemaProbe = read("app/dashboard/parents/_lib/parent-schema.ts");
const gate = read("app/dashboard/parents/_lib/parent-management-gate.ts");
const draft = read("docs/migrations/parents-create-and-link-v1-draft.sql");
const migrationB = read("docs/migrations/members-import-1-6-bulk-rpc-draft.sql");
const createRoute = read("app/api/users/create-parent/route.ts");
const assessment = read("docs/security/create-parent-auth-route-assessment.md");
const importTypes = read("app/dashboard/members/import/_lib/types.ts");
const migrationsDir = read("supabase/migrations/20261216220000_parents_club_id_v1.sql");

function functionBody(source: string, name: string) {
  const start = source.indexOf(`export async function ${name}`);
  assert.ok(start >= 0, name);
  const next = source.indexOf("\nexport async function ", start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

pass("5. link, unlink, edit, and create check the gate before a write", () => {
  for (const name of [
    "updateParentContact",
    "createParentAndLink",
    "createParentContact",
    "deleteParentContact",
  ]) {
    const body = functionBody(actions, name);
    const decision = body.indexOf("rejectClosedWrites");
    const write = body.search(/\.insert\(|\.update\(|\.delete\(|\.rpc\(/);
    assert.ok(decision > 0, name);
    if (write >= 0) {
      assert.ok(decision < write, name);
    }
  }

  for (const name of ["unlinkMemberParent", "linkMemberParent"]) {
    const body = functionBody(memberActions, name);
    const decision = body.indexOf("rejectIfParentWritesClosed");
    const write = body.search(/\.insert\(|\.delete\(/);
    assert.ok(decision > 0 && write > decision, name);
  }
});

pass("7. every parent mutation asks for a club manager", () => {
  for (const name of [
    "searchClubParents",
    "getClubParent",
    "updateParentContact",
    "deleteParentContact",
    "createParentAndLink",
    "createParentContact",
    "listClubParentDirectory",
    "listParentsForExport",
    "exportParentsWorkbook",
    "previewParentCreateDuplicates",
    "previewParentCreateChildren",
  ]) {
    assert.match(functionBody(actions, name), /managerClub|requireClubManager/);
  }
  assert.match(memberActions, /requireClubManager/);
});

pass("13. search always constrains club_id and fails closed without schema", () => {
  const body = functionBody(actions, "searchClubParents");
  const probe = body.indexOf("probeParentsClubSchemaLive");
  const query = body.indexOf('.eq("club_id", clubId)');
  assert.ok(probe > 0 && query > probe);
  assert.match(body, /PARENT_MANAGEMENT_PREPARED_MESSAGE/);
  assert.match(body, /parentsVisibleToClub/);
});

pass("17. create-and-link stays gated and uses the reviewed function", () => {
  const body = functionBody(actions, "createParentAndLink");
  assert.match(body, /rejectClosedWrites/);
  assert.match(body, /decideCreateAndLink/);
  assert.match(body, /create_parent_contact_and_link/);
  assert.doesNotMatch(body, /\.from\("parents"\)\s*\.insert/);
  assert.ok(body.indexOf("rejectClosedWrites") < body.indexOf(".rpc("));
});

pass("18. draft function has both writes and no exception handler", () => {
  assert.match(draft, /insert into public\.parents/);
  assert.match(draft, /insert into public\.members_parents/);
  assert.match(draft, /DO NOT APPLY/);
  assert.doesNotMatch(draft, /exception\s+when/i);
  assert.doesNotMatch(migrationsDir, /create_parent_contact_and_link/);
  const guardians = read("supabase/migrations/20261223110000_parents_guardians_v1.sql");
  assert.match(guardians, /PREPARED ONLY/);
  assert.match(guardians, /create_parent_contact_and_link/);
  assert.match(guardians, /apply_parent_import_batch/);
  assert.doesNotMatch(guardians, /USING \(true\)/);
});

pass("22. parent update does not include club_id or member writes", () => {
  const body = functionBody(actions, "updateParentContact");
  assert.match(body, /first_name: contact\.contact\.firstName/);
  assert.doesNotMatch(body, /club_id:/);
  assert.doesNotMatch(body, /\.from\("members"\)/);
  assert.match(body, /\.eq\("club_id", contact\.contact\.clubId\)/);
  assert.match(body, /revalidateParent\(parsedId, linkedMemberIds\)/);
});

pass("detail and directory show club and load errors instead of hiding them", () => {
  const detail = read("app/dashboard/parents/[id]/page.tsx");
  const directory = read("app/dashboard/parents/page.tsx");
  const forms = read("app/dashboard/members/_components/AddMemberParentForms.tsx");
  assert.match(detail, /Parent not found/);
  assert.match(detail, /loaded\.message/);
  assert.match(directory, /directory\.message/);
  assert.match(forms, /searchGeneration/);
});

pass("delete parent checks links and does not delete members", () => {
  const body = functionBody(actions, "deleteParentContact");
  const detail = read("app/dashboard/parents/[id]/page.tsx");
  const button = read("app/dashboard/parents/_components/DeleteParentButton.tsx");
  assert.match(body, /rejectClosedWrites/);
  assert.match(body, /decideParentDeletion/);
  assert.match(body, /\.from\("parents"\)\s*\.delete\(\)/);
  assert.match(body, /\.eq\("club_id", clubId\)/);
  assert.doesNotMatch(body, /\.from\("members"\)\s*\.delete/);
  assert.doesNotMatch(body, /\.from\("members_parents"\)\s*\.delete/);
  assert.match(detail, /DeleteParentButton/);
  assert.match(detail, /relationshipCount/);
  assert.match(button, /role="dialog"/);
  assert.match(button, /setBusy\(true\)/);
  assert.doesNotMatch(button, /window\.confirm/);
  assert.doesNotMatch(button, /useTransition/);
});

pass("edit duplicate check ignores an unchanged shared phone", () => {
  const body = functionBody(actions, "updateParentContact");
  assert.match(body, /emailChanged \? contact\.contact\.email : null/);
  assert.match(body, /phoneChanged \? contact\.contact\.phone : null/);
});

pass("23. unlink deletes the link only", () => {
  const body = functionBody(memberActions, "unlinkMemberParent");
  assert.match(body, /\.from\("members_parents"\)\s*\.delete\(\)/);
  assert.doesNotMatch(body, /\.from\("parents"\)\s*\.delete/);
});

pass("24. parent management does not create Auth users", () => {
  for (const source of [actions, memberActions, gate]) {
    assert.doesNotMatch(source, /auth\.admin\.createUser/);
    assert.doesNotMatch(source, /from\("profiles"\)/);
    assert.doesNotMatch(source, /create-parent/);
  }
});

pass("25. parent management does not send email", () => {
  for (const source of [actions, memberActions, draft]) {
    assert.doesNotMatch(source, /invite/i);
    assert.doesNotMatch(source, /resend/i);
    assert.doesNotMatch(source, /nodemailer/i);
  }
});

pass("26. create-parent route remains the separate Auth path", () => {
  assert.match(createRoute, /auth\.admin\.createUser/);
  assert.match(createRoute, /club_id/);
  assert.match(createRoute, /role: "parent"/);
  assert.match(assessment, /was not changed/);
  assert.match(assessment, /coach/);
  assert.doesNotMatch(actions, /create-parent\/route/);
});

pass("28. both import write gates stay disabled in source", () => {
  assert.match(importTypes, /export const IMPORT_PRODUCTION_WRITES_ENABLED = false;/);
  assert.match(migrationB, /writes_enabled boolean not null default false/);
  assert.match(migrationB, /v_writes_enabled boolean := false/);
  assert.match(migrationB, /DO NOT APPLY/);
});

pass("parent export stays on the session club and ignores pagination", () => {
  const body = functionBody(actions, "listParentsForExport");
  assert.match(body, /managerClub/);
  assert.match(body, /\.eq\("club_id", clubId\)/);
  assert.match(body, /parentsVisibleToClub/);
  assert.match(body, /EXPORT_PAGE_SIZE/);
  assert.doesNotMatch(body, /DIRECTORY_PAGE_SIZE/);
  assert.doesNotMatch(body, /oib/i);
  const linked = actions.slice(
    actions.indexOf("async function linkedChildrenForExport"),
    actions.indexOf("export async function listParentsForExport")
  );
  assert.match(linked, /chunkIds/);
  assert.match(linked, /\.range\(/);
  assert.doesNotMatch(linked, /oib/i);
});

pass("schema probe is not cached", () => {
  assert.doesNotMatch(schemaProbe, /from "react"/);
  assert.doesNotMatch(schemaProbe, /= cache\(/);
  assert.match(schemaProbe, /cache: "no-store"/);
  assert.match(gate, /=== "true"/);
});

pass("gate is not a public client variable", () => {
  assert.doesNotMatch(gate, /NEXT_PUBLIC_PARENT_MANAGEMENT/);
  assert.doesNotMatch(actions, /localStorage/);
});

console.log("\nAll parent management security contract checks passed.");
