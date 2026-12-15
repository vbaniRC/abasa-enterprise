/**
 * Synthetic tests for Members Import 1.6 idempotency helpers.
 * Run: npx --yes tsx --test app/dashboard/members/import/_lib/idempotency.test.ts
 *
 * Pure functions only — no DB writes. Synthetic data only.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  IMPORT_MEMBERS_BATCH_MAX_ROWS,
  buildCanonicalImportBatchDocument,
  buildImportPayloadFingerprint,
  createImportRunId,
  createImportRunIdentity,
  isImportFingerprintMismatch,
  isSameImportRunAttempt,
  isValidImportRunId,
  normalizeImportBatchFingerprintRow,
  recomputeImportBatchFingerprint,
  toPostgresJsonbText,
  verifyImportBatchFingerprint,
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

describe("buildImportPayloadFingerprint (legacy 1.4)", () => {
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

describe("1.6 canonical batch fingerprint (server recompute)", () => {
  const clubId = "11111111-1111-4111-8111-111111111111";

  const sampleRows = [
    {
      row_number: 2,
      first_name: "Ana",
      last_name: "Horvat",
      email: "Ana@Example.TEST",
      family_contact_email: null,
      phone: null,
      date_of_birth: "2012-03-15",
      external_code: "M-1001",
      oib: "12345678903",
      gender: "F",
      address: null,
    },
    {
      row_number: 1,
      first_name: "Šime",
      last_name: "Đurić",
      email: null,
      family_contact_email: " family@example.test ",
      phone: "+38591",
      date_of_birth: null,
      external_code: "  ",
      oib: null,
      gender: null,
      address: "Zagreb",
    },
  ];

  it("documents IMPORT_MEMBERS_BATCH_MAX_ROWS = 500", () => {
    assert.equal(IMPORT_MEMBERS_BATCH_MAX_ROWS, 500);
  });

  it("normalizes blanks to null and lowercases emails", () => {
    const normalized = normalizeImportBatchFingerprintRow(sampleRows[1]!);
    assert.equal(normalized.external_code, null);
    assert.equal(normalized.email, null);
    assert.equal(normalized.family_contact_email, "family@example.test");
    assert.equal(normalized.first_name, "Šime");
  });

  it("toPostgresJsonbText uses jsonb length-then-bytes key order", () => {
    assert.equal(toPostgresJsonbText(null), "null");
    // Same length → byte order (a before b).
    assert.equal(toPostgresJsonbText({ b: 1, a: null }), '{"a": null, "b": 1}');
    // Shorter keys first (matches Postgres jsonb::text).
    assert.equal(
      toPostgresJsonbText({ aa: 1, b: 2, ccc: 3 }),
      '{"b": 2, "aa": 1, "ccc": 3}'
    );
    assert.equal(
      toPostgresJsonbText({ clubId: "x", rows: [], v: 1 }),
      '{"v": 1, "rows": [], "clubId": "x"}'
    );
    assert.equal(toPostgresJsonbText([2, 1]), "[2, 1]");
  });

  it("recompute is stable regardless of input row order", () => {
    const a = recomputeImportBatchFingerprint({ clubId, rows: sampleRows });
    const b = recomputeImportBatchFingerprint({
      clubId,
      rows: [...sampleRows].reverse(),
    });
    assert.equal(a, b);
    assert.match(a, /^[0-9a-f]{64}$/);
  });

  it("recompute changes when payload identity changes", () => {
    const a = recomputeImportBatchFingerprint({ clubId, rows: sampleRows });
    const b = recomputeImportBatchFingerprint({
      clubId,
      rows: [
        {
          ...sampleRows[0]!,
          email: "other@example.test",
        },
        sampleRows[1]!,
      ],
    });
    assert.notEqual(a, b);
  });

  it("verifyImportBatchFingerprint accepts matching client digest", () => {
    const fingerprint = recomputeImportBatchFingerprint({
      clubId,
      rows: sampleRows,
    });
    const ok = verifyImportBatchFingerprint({
      clubId,
      rows: sampleRows,
      clientFingerprint: fingerprint.toUpperCase(),
    });
    assert.equal(ok.ok, true);
  });

  it("verifyImportBatchFingerprint rejects mismatch", () => {
    const result = verifyImportBatchFingerprint({
      clubId,
      rows: sampleRows,
      clientFingerprint: "0".repeat(64),
    });
    assert.equal(result.ok, false);
  });

  it("canonical document includes v:1 and sorted rows", () => {
    const doc = buildCanonicalImportBatchDocument({ clubId, rows: sampleRows });
    assert.equal(doc.v, 1);
    assert.equal(doc.clubId, clubId);
    assert.equal(doc.rows[0]!.row_number, 1);
    assert.equal(doc.rows[1]!.row_number, 2);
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

  it("prefers batchRows fingerprint when provided", () => {
    const clubId = "22222222-2222-4222-8222-222222222222";
    const identity = createImportRunIdentity({
      clubId,
      batchRows: [
        {
          row_number: 1,
          first_name: "A",
          last_name: "B",
          email: null,
          phone: null,
          date_of_birth: null,
          external_code: null,
          oib: null,
          gender: null,
          address: null,
        },
      ],
      fingerprintInput: { clubId, eligibleRowNumbers: [99] },
    });
    const expected = recomputeImportBatchFingerprint({
      clubId,
      rows: [
        {
          row_number: 1,
          first_name: "A",
          last_name: "B",
          email: null,
          phone: null,
          date_of_birth: null,
          external_code: null,
          oib: null,
          gender: null,
          address: null,
        },
      ],
    });
    assert.equal(identity.payloadFingerprint, expected);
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
    assert.equal(isImportFingerprintMismatch(prior, next), true);
  });
});

describe("write gate", () => {
  it("IMPORT_PRODUCTION_WRITES_ENABLED stays false", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });
});
