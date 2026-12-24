import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildMembersHref } from "../_components/filterUrl";
import {
  membersGroupFilterLabel,
  parseMembersGroupFilter,
  readMembersGroupSearchParam,
  retainClubGroupIds,
  serializeMembersGroupFilter,
  uniqueMemberIds,
} from "./members-group-filter";

const GROUP_A = "11111111-1111-4111-8111-111111111111";
const GROUP_B = "22222222-2222-4222-8222-222222222222";
const GROUP_C = "33333333-3333-4333-8333-333333333333";
const OTHER_CLUB_GROUP = "44444444-4444-4444-8444-444444444444";

test("no groups selected means all groups", () => {
  assert.deepEqual(parseMembersGroupFilter(""), []);
  assert.equal(serializeMembersGroupFilter([]), "");
  assert.equal(membersGroupFilterLabel([]), "All groups");
  assert.equal(buildMembersHref({ group: "" }), "/dashboard/members");
});

test("one group selected keeps the existing single-group URL", () => {
  assert.deepEqual(parseMembersGroupFilter(GROUP_A), [GROUP_A]);
  assert.equal(serializeMembersGroupFilter([GROUP_A]), GROUP_A);
  assert.equal(membersGroupFilterLabel(["Početnici"]), "Početnici");
  assert.equal(
    buildMembersHref({ group: GROUP_A, page: 1 }),
    `/dashboard/members?group=${GROUP_A}`
  );
});

test("multiple groups are stored as sorted unique ids and use OR membership", () => {
  assert.deepEqual(
    parseMembersGroupFilter(`${GROUP_B},${GROUP_A},${GROUP_B}`),
    [GROUP_B, GROUP_A]
  );
  assert.equal(
    serializeMembersGroupFilter([GROUP_B, GROUP_A, GROUP_B]),
    `${GROUP_A},${GROUP_B}`
  );
  assert.equal(membersGroupFilterLabel(["U12", "U14", "U16"]), "3 groups selected");

  const memberships = [
    { member_id: 1, group_id: GROUP_A },
    { member_id: 2, group_id: GROUP_B },
    { member_id: 1, group_id: GROUP_B },
    { member_id: 3, group_id: GROUP_C },
  ];
  const selected = new Set([GROUP_A, GROUP_B]);
  const matched = uniqueMemberIds(
    memberships
      .filter((row) => selected.has(row.group_id))
      .map((row) => row.member_id)
  );
  assert.deepEqual(matched, [1, 2]);
});

test("select all and clear selection serialize the available club groups", () => {
  const available = [GROUP_C, GROUP_A, GROUP_B];
  assert.equal(
    serializeMembersGroupFilter(available),
    `${GROUP_A},${GROUP_B},${GROUP_C}`
  );
  assert.equal(serializeMembersGroupFilter([]), "");
  const filter = readFileSync("app/dashboard/members/_components/GroupFilter.tsx", "utf8");
  assert.match(filter, /Select All/);
  assert.match(filter, /Clear Selection/);
  assert.match(filter, /navigate\(groups\.map\(\(group\) => group\.id\)\)/);
  assert.match(filter, /navigate\(\[\]\)/);
  assert.match(filter, /buttonRef\.current\?\.focus\(\)/);
});

test("a member in several selected groups is listed once", () => {
  assert.deepEqual(uniqueMemberIds([7, 7, 8, 7]), [7, 8]);
  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  assert.match(actions, /uniqueMemberIds/);
  assert.match(actions, /\.in\("group_id", groupIds\)/);
  assert.match(actions, /MEMBERSHIP_PAGE_SIZE/);
  assert.match(actions, /\.range\(from, from \+ MEMBERSHIP_PAGE_SIZE - 1\)/);
  assert.match(actions, /MEMBER_ID_FILTER_CHUNK/);
  assert.match(actions, /chunkMemberIds/);
  assert.match(actions, /\.order\("member_id", \{ ascending: true \}\)/);
  assert.match(actions, /\.order\("group_id", \{ ascending: true \}\)/);
});

test("search, program, and status stay in the group filter URL", () => {
  const href = buildMembersHref({
    search: "ana",
    status: "active",
    program: GROUP_C,
    group: serializeMembersGroupFilter([GROUP_A, GROUP_B]),
    page: 1,
  });
  assert.equal(
    href,
    `/dashboard/members?search=ana&status=active&program=${GROUP_C}&group=${GROUP_A}%2C${GROUP_B}`
  );
  const page = readFileSync("app/dashboard/members/page.tsx", "utf8");
  assert.match(page, /search=\{result\.search\}/);
  assert.match(page, /status=\{result\.status\}/);
  assert.match(page, /program=\{result\.program\}/);
  assert.match(page, /group=\{result\.group\}/);
});

test("changing the group selection resets pagination", () => {
  const filter = readFileSync("app/dashboard/members/_components/GroupFilter.tsx", "utf8");
  assert.match(filter, /page: 1/);
  assert.equal(
    buildMembersHref({
      group: serializeMembersGroupFilter([GROUP_A, GROUP_B]),
      page: 1,
    }).includes("page="),
    false
  );
});

test("selected groups survive refresh and direct links", () => {
  const serialized = serializeMembersGroupFilter([GROUP_B, GROUP_A]);
  assert.deepEqual(parseMembersGroupFilter(serialized), [GROUP_A, GROUP_B]);
  assert.equal(
    readMembersGroupSearchParam([GROUP_A, GROUP_B]),
    `${GROUP_A},${GROUP_B}`
  );
  assert.deepEqual(
    parseMembersGroupFilter(readMembersGroupSearchParam([GROUP_B, GROUP_A])),
    [GROUP_B, GROUP_A]
  );
  const page = readFileSync("app/dashboard/members/page.tsx", "utf8");
  assert.match(page, /readMembersGroupSearchParam\(searchParams\?\.group\)/);
  assert.match(page, /group !== result\.group/);
});

test("invalid and duplicate group ids are dropped", () => {
  assert.deepEqual(
    parseMembersGroupFilter(`not-a-uuid,${GROUP_A},,${GROUP_A},123`),
    [GROUP_A]
  );
  assert.equal(serializeMembersGroupFilter(["nope", GROUP_A, GROUP_A]), GROUP_A);
});

test("group ids are kept only when they belong to the current club options", () => {
  const clubGroups = new Set([GROUP_A, GROUP_B]);
  assert.deepEqual(
    retainClubGroupIds([GROUP_A, OTHER_CLUB_GROUP, GROUP_B], clubGroups),
    [GROUP_A, GROUP_B]
  );
  assert.deepEqual(retainClubGroupIds([OTHER_CLUB_GROUP], clubGroups), []);

  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  assert.match(actions, /requireClubManager/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.match(actions, /retainClubGroupIds/);
  assert.match(actions, /\.eq\("club_id", scope\.clubId\)/);
  assert.doesNotMatch(actions, /searchParams/);
});

test("PDF and Excel exports reuse the same multi-group scope and ignore the current page", () => {
  const actions = readFileSync("app/dashboard/members/_lib/actions.ts", "utf8");
  const exportFn = actions.slice(
    actions.indexOf("async function loadMembersForExport"),
    actions.indexOf("export async function exportMembersWorkbook")
  );
  const printPage = readFileSync("app/dashboard/members/print/page.tsx", "utf8");
  const directoryActions = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );

  assert.match(exportFn, /resolveMembersListScope/);
  assert.match(exportFn, /EXPORT_PAGE_SIZE/);
  assert.doesNotMatch(exportFn, /parsed\.page/);
  assert.match(actions, /membersGroupFilterLabel/);
  assert.match(printPage, /readMembersGroupSearchParam\(searchParams\?\.group\)/);
  assert.match(printPage, /listMembersForExport/);
  assert.match(directoryActions, /group: filters\.group/);
  assert.match(directoryActions, /exportMembersWorkbook/);
  assert.match(directoryActions, /printHref/);
});

test("group multiselect stays keyboard accessible and usable on a narrow screen", () => {
  const filter = readFileSync("app/dashboard/members/_components/GroupFilter.tsx", "utf8");
  assert.match(filter, /aria-label="Filter by group"/);
  assert.match(filter, /aria-haspopup="listbox"/);
  assert.match(filter, /aria-multiselectable="true"/);
  assert.match(filter, /role="listbox"/);
  assert.match(filter, /role="option"/);
  assert.match(filter, /aria-selected=\{checked\}/);
  assert.match(filter, /event\.key === "Escape"/);
  assert.match(filter, /event\.key === "ArrowDown"/);
  assert.match(filter, /event\.key === "ArrowUp"/);
  assert.match(filter, /event\.key === "Enter" \|\| event\.key === " "/);
  assert.match(filter, /type="checkbox"/);
  assert.match(filter, /pointer-events-none/);
  assert.match(filter, /selectedIdsRef/);
  assert.match(filter, /draftIds/);
  assert.match(filter, /pendingGroups/);
  assert.match(filter, /groupSeq=\$\{seq\}/);
  assert.match(filter, /crypto\.randomUUID\(\)/);
  assert.match(filter, /item\.seq === groupSeq/);
  assert.match(filter, /pendingGroups\.slice\(arrivedIndex \+ 1\)/);
  const page = readFileSync("app/dashboard/members/page.tsx", "utf8");
  assert.match(page, /groupSeq=\{groupSeq\}/);
  assert.match(
    page,
    /key=\{\`\$\{result\.search\}\|\$\{result\.status\}\|\$\{result\.program\}\`\}/
  );
  assert.match(filter, /option\.contains\(active\)/);
  assert.match(filter, /max-h-72/);
  assert.match(filter, /overflow-y-auto/);
  assert.match(filter, /w-full/);
  assert.match(filter, /min-w-0/);
  assert.doesNotMatch(filter, /<select/);
});
