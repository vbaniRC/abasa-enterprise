import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const toolbarSource = readFileSync(
  resolve("app/dashboard/members/_components/MembersToolbar.tsx"),
  "utf8"
);
const pageSource = readFileSync(
  resolve("app/dashboard/members/page.tsx"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("exports MembersToolbar with search/filters/clear/count slots", () => {
  assert.match(toolbarSource, /export function MembersToolbar/);
  assert.match(toolbarSource, /export type MembersToolbarProps/);
  assert.match(toolbarSource, /search:\s*ReactNode/);
  assert.match(toolbarSource, /filters:\s*ReactNode/);
  assert.match(toolbarSource, /clear\?:\s*ReactNode/);
  assert.match(toolbarSource, /count\?:\s*ReactNode/);
  assert.match(toolbarSource, /filtersActive\?/);
  assert.match(toolbarSource, /resultCount\?/);
});

pass("stacks on mobile and stays scannable on desktop without overflow", () => {
  assert.match(toolbarSource, /min-w-0/);
  assert.match(toolbarSource, /flex-col/);
  assert.match(toolbarSource, /lg:flex-row/);
  assert.match(toolbarSource, /sm:grid-cols-2/);
  assert.match(toolbarSource, /xl:grid-cols-3/);
  assert.doesNotMatch(toolbarSource, /overflow-x-scroll/);
  assert.doesNotMatch(toolbarSource, /whitespace-nowrap/);
});

pass("announces result count with aria-live polite when filters active", () => {
  assert.match(toolbarSource, /aria-live="polite"/);
  assert.match(toolbarSource, /filtersActive/);
  assert.match(toolbarSource, /resultCount/);
  assert.match(toolbarSource, /members match/);
});

pass("page wires MembersToolbar with existing search and filter controls", () => {
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_components\/MembersToolbar"/
  );
  assert.match(pageSource, /<MembersToolbar/);
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_components\/SearchBar"/
  );
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_components\/StatusFilter"/
  );
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_components\/GroupFilter"/
  );
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_components\/ProgramFilter"/
  );
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_components\/filterUrl"/
  );
  assert.match(pageSource, /buildMembersHref/);
  assert.match(pageSource, /<SearchBar/);
  assert.match(pageSource, /<ProgramFilter/);
  assert.match(pageSource, /<GroupFilter/);
  assert.match(pageSource, /<StatusFilter/);
  assert.match(pageSource, /filtersActive=\{filtersActive\}/);
  assert.match(pageSource, /resultCount=\{result\.count\}/);
});

pass("page preserves MemberRow table and pagination", () => {
  assert.match(pageSource, /<MemberRow/);
  assert.match(pageSource, /Previous/);
  assert.match(pageSource, /Next/);
  assert.match(pageSource, /result\.totalPages/);
});

pass("page uses Members 2.0 empty copy strings", () => {
  assert.match(pageSource, /EMPTY_MEMBERS_MATCH_TITLE/);
  assert.match(pageSource, /EMPTY_MEMBERS_MATCH_MESSAGE/);
  assert.match(
    pageSource,
    /from "@\/app\/dashboard\/members\/_lib\/members-empty-copy"/
  );
  assert.match(pageSource, /<ClearMembersFilters/);
  assert.match(pageSource, /<MembersFilterSummary/);
});

pass("toolbar does not import AbasaPulse or members actions", () => {
  assert.doesNotMatch(toolbarSource, /AbasaPulse/);
  assert.doesNotMatch(toolbarSource, /members\/_lib\/actions/);
  assert.doesNotMatch(pageSource, /AbasaPulse/);
});

console.log("MembersToolbar contract tests complete.");
