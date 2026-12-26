import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterMembers, foldMemberSearch, memberMatchesQuery } from "./member-search";

const members = [
  { id: 1, firstName: "Paola", lastName: "Crevatini Rebsamen" },
  { id: 2, firstName: "Čedo", lastName: "Šimić" },
  { id: 3, firstName: "Đuro", lastName: "Horvat" },
  { id: 4, firstName: "Ana", lastName: "Kovač" },
];

describe("membership payments member search", () => {
  it("matches partial first or last names without case sensitivity", () => {
    assert.equal(memberMatchesQuery(members[0], "pao"), true);
    assert.equal(memberMatchesQuery(members[0], "REBSAMEN"), true);
    assert.equal(memberMatchesQuery(members[0], "nika"), false);
  });

  it("matches Croatian characters with or without diacritics", () => {
    assert.equal(foldMemberSearch("Čedo"), "cedo");
    assert.equal(memberMatchesQuery(members[1], "cedo"), true);
    assert.equal(memberMatchesQuery(members[1], "simic"), true);
    assert.equal(memberMatchesQuery(members[2], "duro"), true);
    assert.equal(memberMatchesQuery(members[3], "kovac"), true);
  });

  it("limits visible results for large member lists", () => {
    const many = Array.from({ length: 80 }, (_, index) => ({
      id: index + 1,
      firstName: "Member",
      lastName: String(index + 1),
    }));
    assert.equal(filterMembers(many, "member").length, 50);
  });
});
