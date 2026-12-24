/**
 * Run: npx tsx --test app/dashboard/members/import/_lib/safe-reset-import-compat.test.ts
 *
 * Inactive retained members must still match incoming import rows.
 * Synthetic data only.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyDuplicate,
  type ExistingMemberCandidate,
} from "./duplicates";
import type { MappedImportValues } from "./types";

const SYNTHETIC_VALID_OIB = "12345678903";

function mapped(
  partial: Partial<MappedImportValues> &
    Pick<MappedImportValues, "first_name" | "last_name">
): MappedImportValues {
  return {
    external_code: null,
    parent_names_raw: null,
    date_of_birth: null,
    gender: null,
    oib: null,
    phone: null,
    address: null,
    email: null,
    nameParse: null,
    ...partial,
  };
}

const inactiveProtected: ExistingMemberCandidate = {
  id: 404,
  first_name: "Lana",
  last_name: "Babic",
  email: "lana.babic@example.test",
  phone: "0910001111",
  date_of_birth: "2014-05-20",
  oib: SYNTHETIC_VALID_OIB,
  external_code: "M-SAFE-1",
};

describe("Safe Reset import compatibility", () => {
  it("matches an inactive retained member by OIB", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Lana",
        last_name: "Babic",
        oib: SYNTHETIC_VALID_OIB,
      }),
      [inactiveProtected]
    );

    assert.equal(result.class, "EXACT_MATCH");
    assert.equal(result.matches[0]?.id, 404);
    assert.notEqual(result.plannedAction, "insert");
  });

  it("matches an inactive retained member by external code", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Lana",
        last_name: "Babic",
        external_code: "M-SAFE-1",
      }),
      [inactiveProtected]
    );

    assert.equal(result.class, "EXACT_MATCH");
    assert.equal(result.matches[0]?.id, 404);
  });

  it("does not treat a shared email alone as an exact identity match", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Different",
        last_name: "Person",
        email: "lana.babic@example.test",
      }),
      [inactiveProtected]
    );

    assert.notEqual(result.class, "EXACT_MATCH");
  });

  it("does not plan an automatic reactivation for an identity match", () => {
    const result = classifyDuplicate(
      mapped({
        first_name: "Lana",
        last_name: "Babic",
        oib: SYNTHETIC_VALID_OIB,
      }),
      [inactiveProtected]
    );

    assert.equal(result.plannedAction, "review_existing");
  });
});
