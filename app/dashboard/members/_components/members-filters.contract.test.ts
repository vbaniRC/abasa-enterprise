import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import { MEMBER_STATUS_FILTERS } from "@/app/dashboard/members/_components/StatusFilter";
import {
  EMPTY_MEMBERS_MATCH_MESSAGE,
  EMPTY_MEMBERS_MATCH_TITLE,
} from "@/app/dashboard/members/_lib/members-empty-copy";

const statusFilterSource = readFileSync(
  resolve("app/dashboard/members/_components/StatusFilter.tsx"),
  "utf8"
);
const clearFiltersSource = readFileSync(
  resolve("app/dashboard/members/_components/ClearMembersFilters.tsx"),
  "utf8"
);
const summarySource = readFileSync(
  resolve("app/dashboard/members/_components/MembersFilterSummary.tsx"),
  "utf8"
);
const emptyCopySource = readFileSync(
  resolve("app/dashboard/members/_lib/members-empty-copy.ts"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("status filter options are All / Active / Inactive only", () => {
  assert.deepEqual(
    MEMBER_STATUS_FILTERS.map((item) => item.value),
    ["all", "active", "inactive"]
  );
  assert.deepEqual(
    MEMBER_STATUS_FILTERS.map((item) => item.label),
    ["All", "Active", "Inactive"]
  );
  assert.equal(
    MEMBER_STATUS_FILTERS.some(
      (item) => (item.value as string) === "pending"
    ),
    false
  );
  assert.doesNotMatch(
    statusFilterSource,
    /\{\s*label:\s*"Pending"\s*,\s*value:\s*"pending"\s*\}/
  );
});

pass("documents Pending removal due to active-boolean schema", () => {
  assert.match(
    statusFilterSource,
    /Pending was removed because the members[\s\S]*`active` boolean/
  );
});

pass("clear filters navigates to bare members href (drops all filter params)", () => {
  assert.match(clearFiltersSource, /buildMembersHref\(\{\}\)/);
  assert.match(clearFiltersSource, /Clear filters/);
  assert.equal(buildMembersHref({}), "/dashboard/members");
  assert.equal(
    buildMembersHref({
      search: "ana",
      status: "active",
      program: "p1",
      group: "g1",
      page: 3,
    }),
    "/dashboard/members?search=ana&status=active&program=p1&group=g1&page=3"
  );
});

pass("filter summary exposes accessible results count and clear affordance props", () => {
  assert.match(summarySource, /aria-live="polite"/);
  assert.match(summarySource, /aria-atomic="true"/);
  assert.match(summarySource, /clearAffordance/);
  assert.match(summarySource, /chips/);
  assert.match(summarySource, /count/);
});

pass("empty-match copy constants are exported as specified", () => {
  assert.equal(EMPTY_MEMBERS_MATCH_TITLE, "No members match your search.");
  assert.equal(
    EMPTY_MEMBERS_MATCH_MESSAGE,
    "Try adjusting your search or filters."
  );
  assert.match(emptyCopySource, /EMPTY_MEMBERS_MATCH_TITLE/);
  assert.match(emptyCopySource, /EMPTY_MEMBERS_MATCH_MESSAGE/);
});

pass("status filter keeps URL-driven composability with other params", () => {
  assert.match(statusFilterSource, /useSearchParams/);
  assert.match(statusFilterSource, /params\.set\("page", "1"\)/);
  assert.match(statusFilterSource, /params\.delete\("status"\)/);
  assert.match(statusFilterSource, /aria-label="Filter by status"/);
});

console.log("Members filters contract tests complete.");
