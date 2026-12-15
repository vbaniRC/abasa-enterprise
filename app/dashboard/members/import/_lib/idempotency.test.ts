/**
 * Synthetic tests for Members Import 1.4 idempotency helpers.
 * Run: npx --yes tsx --test app/dashboard/members/import/_lib/idempotency.test.ts
 *
 * Pure functions only — no DB writes. Synthetic data only.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildImportPayloadFingerprint,
  createImportRunId,
  createImportRunIdentity,
  isSameImportRunAttempt,
  isValidImportRunId,
} from "./idempotency";
import { IMPORT_PRODUCTION_WRITES_ENABLED } from "./types";

describe("createImportRunId", () => {
  it("returns a UUID v4 ImportRunId", () => {
    const id = createImportRunId();
    assert.equal(typeof id, "string");
    assert.equal(isValidImportRunId(id), true);
  });

  it("mints distinct ids across calls", () => {
    const a = createImportRunId();
    const b = createImportRunId();
    assert.notEqual(a, b);
  });
});

describe("isValidImportRunId", () => {
  it("accepts UUID v4", () => {
    assert.equal(
      isValidImportRunId("550e8400-e29b-41d4-a716-446655440000"),
      true
    );
  });

  it("rejects non-v4 / garbage", () => {
    assert.equal(isValidImportRunId(""), false);
    assert.equal(isValidImportRunId("not-a-uuid"), false);
    // version nibble not 4
    assert.equal(
      isValidImportRunId("550e8400-e29b-11d4-a716-446655440000"),
      false
    );
  });
});

describe("buildImportPayloadFingerprint", () => {
  it("is stable for the same canonical input (order-independent rows)", () => {
    const base = {
      clubId: "11111111-1111-4111-8111-111111111111",
      eligibleRowNumbers: [3, 1, 2],
      rowIdentityKeys: [
        { rowNumber: 2, oib: "12345678903", external_code: null },
        { rowNumber: 1, oib: null, external_code: "M-1" },
        { rowNumber: 3, oib: null, external_code: "M-3" },
      ],
    };

    const a = buildImportPayloadFingerprint(base);
    const b = buildImportPayloadFingerprint({
      ...base,
      eligibleRowNumbers: [1, 2, 3],
      rowIdentityKeys: [...base.rowIdentityKeys].reverse(),
    });

    assert.equal(a, b);
    assert.match(a, /^[0-9a-f]{64}$/);
  });

  it("changes when eligible rows or identity keys change", () => {
    const clubId = "11111111-1111-4111-8111-111111111111";
    const a = buildImportPayloadFingerprint({
      clubId,
      eligibleRowNumbers: [1, 2],
    });
    const b = buildImportPayloadFingerprint({
      clubId,
      eligibleRowNumbers: [1, 3],
    });
    const c = buildImportPayloadFingerprint({
      clubId,
      eligibleRowNumbers: [1, 2],
      rowIdentityKeys: [
        { rowNumber: 1, oib: "00000000001", external_code: null },
      ],
    });

    assert.notEqual(a, b);
    assert.notEqual(a, c);
  });
});

describe("createImportRunIdentity + isSameImportRunAttempt", () => {
  it("reuses provided runId and attaches fingerprint", () => {
    const runId = createImportRunId();
    const clubId = "22222222-2222-4222-8222-222222222222";
    const identity = createImportRunIdentity({
      clubId,
      runId,
      fingerprintInput: {
        clubId,
        eligibleRowNumbers: [4, 5],
      },
    });

    assert.equal(identity.runId, runId);
    assert.equal(identity.clubId, clubId);
    assert.equal(typeof identity.payloadFingerprint, "string");
    assert.equal(identity.payloadFingerprint?.length, 64);
  });

  it("treats same club + runId + fingerprint as same attempt (retry)", () => {
    const clubId = "22222222-2222-4222-8222-222222222222";
    const runId = createImportRunId();
    const fingerprintInput = {
      clubId,
      eligibleRowNumbers: [1],
      rowIdentityKeys: [
        { rowNumber: 1, oib: null, external_code: "SYN-1" },
      ],
    };

    const prior = createImportRunIdentity({ clubId, runId, fingerprintInput });
    const next = createImportRunIdentity({ clubId, runId, fingerprintInput });

    assert.equal(isSameImportRunAttempt(prior, next), true);
  });

  it("rejects different runId or club", () => {
    const clubA = "22222222-2222-4222-8222-222222222222";
    const clubB = "33333333-3333-4333-8333-333333333333";
    const runId = createImportRunId();

    const prior = createImportRunIdentity({ clubId: clubA, runId });
    const otherRun = createImportRunIdentity({
      clubId: clubA,
      runId: createImportRunId(),
    });
    const otherClub = createImportRunIdentity({ clubId: clubB, runId });

    assert.equal(isSameImportRunAttempt(prior, otherRun), false);
    assert.equal(isSameImportRunAttempt(prior, otherClub), false);
  });

  it("rejects mismatched fingerprints for the same runId", () => {
    const clubId = "22222222-2222-4222-8222-222222222222";
    const runId = createImportRunId();
    const prior = createImportRunIdentity({
      clubId,
      runId,
      fingerprintInput: { clubId, eligibleRowNumbers: [1] },
    });
    const next = createImportRunIdentity({
      clubId,
      runId,
      fingerprintInput: { clubId, eligibleRowNumbers: [1, 2] },
    });

    assert.equal(isSameImportRunAttempt(prior, next), false);
  });
});

describe("write gate", () => {
  it("IMPORT_PRODUCTION_WRITES_ENABLED stays false", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });
});
