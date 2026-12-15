/**
 * Synthetic tests for Import 1.6 email disposition (no real PII).
 * Run: npx tsx --test app/dashboard/members/import/_lib/email-disposition.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyEmailDispositionToPayload,
  classifyEmailDispositions,
  emailDispositionIssues,
  isPlausibleImportEmail,
  isTrustedImportEmailDisposition,
  resolveBatchEmailAssignments,
  toRowEmailDisposition,
} from "./email-disposition";
import { IMPORT_PRODUCTION_WRITES_ENABLED } from "./types";

describe("email disposition classifier", () => {
  it("empty → none", () => {
    const [a, b, c] = classifyEmailDispositions([
      { rowNumber: 1, email: null },
      { rowNumber: 2, email: "" },
      { rowNumber: 3, email: "   " },
    ]);

    assert.equal(a?.disposition, "none");
    assert.equal(a?.email, null);
    assert.equal(a?.family_contact_email, null);
    assert.equal(a?.sourceEmail, null);
    assert.equal(b?.disposition, "none");
    assert.equal(c?.disposition, "none");
    assert.match(a?.reportNote ?? "", /No source email/);
  });

  it("unique-in-batch plausible email → member_email", () => {
    const [only] = classifyEmailDispositions([
      { rowNumber: 2, email: "  Ana.Unique@Example.TEST " },
    ]);

    assert.equal(only?.disposition, "member_email");
    assert.equal(only?.email, "ana.unique@example.test");
    assert.equal(only?.family_contact_email, null);
    assert.equal(only?.sourceEmail, "Ana.Unique@Example.TEST");
    assert.equal(only?.sharedBatchCount, 1);
    assert.equal(only?.normalizedEmail, "ana.unique@example.test");
    assert.match(only?.reportNote ?? "", /members\.email/);
  });

  it("shared normalized email within batch → family_contact (email null explicit)", () => {
    const results = classifyEmailDispositions([
      { rowNumber: 10, email: "Parent.Shared@Example.TEST" },
      { rowNumber: 11, email: "  parent.shared@example.test " },
      { rowNumber: 12, email: "sibling.unique@example.test" },
    ]);

    assert.equal(results[0]?.disposition, "family_contact");
    assert.equal(results[1]?.disposition, "family_contact");
    assert.equal(results[0]?.email, null);
    assert.equal(results[1]?.email, null);
    assert.equal(
      results[0]?.family_contact_email,
      "parent.shared@example.test"
    );
    assert.equal(
      results[1]?.family_contact_email,
      "parent.shared@example.test"
    );
    assert.equal(results[0]?.sharedBatchCount, 2);
    assert.equal(results[1]?.sharedBatchCount, 2);
    assert.match(results[0]?.reportNote ?? "", /not a silent discard/i);
    assert.match(results[0]?.reportNote ?? "", /Parent\.Shared@Example\.TEST/);

    assert.equal(results[2]?.disposition, "member_email");
    assert.equal(results[2]?.email, "sibling.unique@example.test");
    assert.equal(results[2]?.family_contact_email, null);
  });

  it("implausible / ambiguous email → review (neither column assigned)", () => {
    const [bad] = classifyEmailDispositions([
      { rowNumber: 5, email: "not-an-email" },
    ]);

    assert.equal(bad?.disposition, "review");
    assert.equal(bad?.email, null);
    assert.equal(bad?.family_contact_email, null);
    assert.equal(bad?.sourceEmail, "not-an-email");
    assert.match(bad?.reportNote ?? "", /review/i);
    assert.match(bad?.reportNote ?? "", /not-an-email/);
  });

  it("three siblings sharing one contact all get family_contact", () => {
    const shared = "family.contact@example.test";
    const results = classifyEmailDispositions([
      { rowNumber: 1, email: shared },
      { rowNumber: 2, email: shared },
      { rowNumber: 3, email: shared },
    ]);

    assert.ok(results.every((r) => r.disposition === "family_contact"));
    assert.ok(results.every((r) => r.email === null));
    assert.ok(
      results.every((r) => r.family_contact_email === shared && r.sharedBatchCount === 3)
    );
  });

  it("isPlausibleImportEmail matches simple shape", () => {
    assert.equal(isPlausibleImportEmail("a@b.c"), true);
    assert.equal(isPlausibleImportEmail("bad"), false);
    assert.equal(isPlausibleImportEmail("a@b"), false);
  });

  it("isTrustedImportEmailDisposition requires mapped email match", () => {
    assert.equal(
      isTrustedImportEmailDisposition({
        mappedEmail: "parent.shared@example.test",
        disposition: {
          disposition: "family_contact",
          sourceEmail: "parent.shared@example.test",
          normalizedEmail: "parent.shared@example.test",
          sharedBatchCount: 2,
          reportNote: "shared",
        },
      }),
      true
    );
    assert.equal(
      isTrustedImportEmailDisposition({
        mappedEmail: "parent.shared@example.test",
        disposition: {
          disposition: "member_email",
          sourceEmail: "other@example.test",
          normalizedEmail: "other@example.test",
          sharedBatchCount: 1,
          reportNote: "stale",
        },
      }),
      false
    );
    assert.equal(
      isTrustedImportEmailDisposition({
        mappedEmail: null,
        disposition: {
          disposition: "none",
          sourceEmail: null,
          normalizedEmail: null,
          sharedBatchCount: 0,
          reportNote: "none",
        },
      }),
      true
    );
  });

  it("rejects review for plausible emails and member_email when batch-shared", () => {
    assert.equal(
      isTrustedImportEmailDisposition({
        mappedEmail: "solo@example.test",
        disposition: {
          disposition: "review",
          sourceEmail: "solo@example.test",
          normalizedEmail: "solo@example.test",
          sharedBatchCount: 0,
          reportNote: "spoofed review",
        },
      }),
      false
    );
    assert.equal(
      isTrustedImportEmailDisposition({
        mappedEmail: "shared@example.test",
        disposition: {
          disposition: "member_email",
          sourceEmail: "shared@example.test",
          normalizedEmail: "shared@example.test",
          sharedBatchCount: 1,
          reportNote: "unique",
        },
        submittedBatchShareCount: 2,
      }),
      false
    );
  });

  it("resolveBatchEmailAssignments reclassifies shared member_email claims", () => {
    const shared = "family@example.test";
    const assignments = resolveBatchEmailAssignments([
      {
        rowNumber: 1,
        email: shared,
        emailDisposition: {
          disposition: "member_email",
          sourceEmail: shared,
          normalizedEmail: shared,
          sharedBatchCount: 1,
          reportNote: "spoofed unique",
        },
      },
      {
        rowNumber: 2,
        email: shared,
        emailDisposition: {
          disposition: "member_email",
          sourceEmail: shared,
          normalizedEmail: shared,
          sharedBatchCount: 1,
          reportNote: "spoofed unique",
        },
      },
    ]);
    assert.equal(assignments[0]?.disposition, "family_contact");
    assert.equal(assignments[1]?.disposition, "family_contact");
    assert.equal(assignments[0]?.email, null);
    assert.equal(assignments[0]?.family_contact_email, shared);
  });
});

describe("disposition reporting helpers", () => {
  it("emailDispositionIssues never silent for family_contact / review", () => {
    const [family] = classifyEmailDispositions([
      { rowNumber: 1, email: "shared@example.test" },
      { rowNumber: 2, email: "shared@example.test" },
    ]);
    const familyIssues = emailDispositionIssues(family!);
    assert.equal(familyIssues[0]?.code, "email_disposition_family_contact");
    assert.equal(familyIssues[0]?.severity, "warning");

    const [review] = classifyEmailDispositions([
      { rowNumber: 3, email: "nope" },
    ]);
    const reviewIssues = emailDispositionIssues(review!);
    assert.equal(reviewIssues[0]?.code, "email_disposition_review");
    assert.match(reviewIssues[0]?.message ?? "", /nope/);
  });

  it("toRowEmailDisposition + applyEmailDispositionToPayload shape", () => {
    const [assignment] = classifyEmailDispositions([
      { rowNumber: 1, email: "solo@example.test" },
    ]);
    assert.ok(assignment);

    const rowShape = toRowEmailDisposition(assignment);
    assert.equal(rowShape.disposition, "member_email");
    assert.equal("email" in rowShape, false);

    const payload = applyEmailDispositionToPayload(
      {
        club_id: "00000000-0000-4000-8000-000000000101",
        first_name: "Ana",
        last_name: "Test",
        phone: null,
        date_of_birth: null,
        external_code: null,
        oib: null,
        gender: null,
        address: null,
        active: true,
      },
      assignment
    );

    assert.equal(payload.email_disposition, "member_email");
    assert.equal(payload.email, "solo@example.test");
    assert.equal(payload.family_contact_email, null);
  });

  it("write gate stays false (email model does not enable writes)", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });
});
