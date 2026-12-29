import assert from "node:assert/strict";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  buildLicenseDocumentPath,
  clubLocalDate,
  coachLicenseStatus,
  COACH_LICENSE_DOCUMENT_BUCKET,
  COACH_LICENSE_SIGNED_URL_TTL_SECONDS,
  COACH_LICENSE_WARNING_DAYS,
  daysUntilExpiration,
  detectLicenseDocumentMime,
  isLicenseDocumentPathOwned,
  sanitizeLicenseFilename,
  validateLicenseDates,
  validateLicenseDocument,
} from "@/app/dashboard/coaches/_lib/coach-licenses";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const today = "2026-12-29";

pass("license statuses follow inclusive expiration and the 30-day warning", () => {
  assert.equal(COACH_LICENSE_WARNING_DAYS, 30);
  assert.equal(coachLicenseStatus(null, today), "no_expiration");
  assert.equal(coachLicenseStatus("2027-02-01", today), "active");
  assert.equal(coachLicenseStatus("2027-01-28", today), "expiring_soon");
  assert.equal(coachLicenseStatus("2026-12-30", today), "expiring_soon");
  assert.equal(coachLicenseStatus(today, today), "expiring_soon");
  assert.equal(coachLicenseStatus("2026-12-28", today), "expired");
  assert.equal(daysUntilExpiration(today, today), 0);
  assert.equal(daysUntilExpiration("2026-12-30", today), 1);
  assert.equal(daysUntilExpiration(null, today), null);
});

pass("warning threshold boundary is inclusive", () => {
  assert.equal(coachLicenseStatus("2027-01-28", today, 30), "expiring_soon");
  assert.equal(coachLicenseStatus("2027-01-29", today, 30), "active");
});

pass("club timezone chooses the local calendar day", () => {
  const instant = new Date("2026-12-29T23:30:00Z");
  assert.equal(clubLocalDate(instant, "Europe/Zagreb"), "2026-12-30");
  assert.equal(clubLocalDate(instant, "UTC"), "2026-12-29");
  assert.equal(coachLicenseStatus("2026-12-29", clubLocalDate(instant, "Europe/Zagreb")), "expired");
  assert.equal(coachLicenseStatus("2026-12-29", clubLocalDate(instant, "UTC")), "expiring_soon");
});

pass("invalid date ranges are rejected and optional expiration is allowed", () => {
  assert.equal(validateLicenseDates("2026-01-10", null).ok, true);
  assert.equal(validateLicenseDates("2026-01-10", "2026-01-10").ok, true);
  assert.equal(validateLicenseDates("2026-01-10", "2026-01-09").ok, false);
});

pass("document validation uses file content rather than the browser MIME type", () => {
  const pdf = validateLicenseDocument({
    bytes: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]),
    fileName: "license.pdf",
    declaredType: "application/pdf",
  });
  const jpeg = validateLicenseDocument({
    bytes: Uint8Array.from([0xff, 0xd8, 0xff, 0x00]),
    fileName: "scan.jpg",
    declaredType: "image/jpeg",
  });
  const spoofed = validateLicenseDocument({
    bytes: Uint8Array.from([0x25, 0x50, 0x44, 0x46]),
    fileName: "license.pdf",
    declaredType: "image/png",
  });
  const invalid = validateLicenseDocument({
    bytes: Uint8Array.from([0x00, 0x01, 0x02]),
    fileName: "notes.txt",
    declaredType: "text/plain",
  });
  const oversized = validateLicenseDocument({
    bytes: new Uint8Array(10 * 1024 * 1024 + 1),
    fileName: "big.pdf",
    declaredType: "application/pdf",
  });

  assert.equal(pdf.ok, true);
  assert.equal(jpeg.ok, true);
  assert.equal(spoofed.ok, false);
  assert.equal(invalid.ok, false);
  assert.equal(oversized.ok, false);
  assert.equal(detectLicenseDocumentMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), "image/png");
});

pass("filenames and storage paths reject traversal", () => {
  assert.equal(sanitizeLicenseFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeLicenseFilename("Coach License 1.pdf"), "Coach-License-1.pdf");
  assert.equal(sanitizeLicenseFilename("license..pdf"), "license.pdf");
  const dotted = buildLicenseDocumentPath({
    clubId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    coachId: "10000000-0000-4000-8000-000000000003",
    licenseId: "40000000-0000-4000-8000-000000000001",
    fileName: "license..pdf",
    uniqueId: "doc-2",
  });
  assert.equal(dotted.includes(".."), false);
  assert.equal(
    isLicenseDocumentPathOwned({
      path: dotted,
      clubId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      coachId: "10000000-0000-4000-8000-000000000003",
      licenseId: "40000000-0000-4000-8000-000000000001",
    }),
    true
  );
  const path = buildLicenseDocumentPath({
    clubId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    coachId: "10000000-0000-4000-8000-000000000003",
    licenseId: "40000000-0000-4000-8000-000000000001",
    fileName: "../secret.pdf",
    uniqueId: "doc-1",
  });
  assert.equal(path.includes(".."), false);
  assert.equal(
    isLicenseDocumentPathOwned({
      path,
      clubId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      coachId: "10000000-0000-4000-8000-000000000003",
      licenseId: "40000000-0000-4000-8000-000000000001",
    }),
    true
  );
  assert.equal(
    isLicenseDocumentPathOwned({
      path: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/10000000-0000-4000-8000-000000000003/40000000-0000-4000-8000-000000000001/doc.pdf",
      clubId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      coachId: "10000000-0000-4000-8000-000000000003",
      licenseId: "40000000-0000-4000-8000-000000000001",
    }),
    false
  );
});

pass("signed document links are short-lived and the bucket stays private by name", () => {
  assert.equal(COACH_LICENSE_DOCUMENT_BUCKET, "coach-license-documents");
  assert.equal(COACH_LICENSE_SIGNED_URL_TTL_SECONDS, 60);
});

pass("only club managers may administer licenses", () => {
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
});
