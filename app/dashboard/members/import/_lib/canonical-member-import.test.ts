import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { sha256Hex } from "./canonical-member-import";
import { suggestColumnMapping } from "./column-mapping";
import {
  readGeneralMemberImportMode,
  resolveMemberImportLiveGate,
} from "./general-member-import";
import { parseManualResolutionEnvelope, prepareResolvedMemberPayload } from "./manual-resolution";
import { parseImportFile } from "./parse";
import { buildImportRows } from "./pipeline";
import { persistImportMembersBatch } from "./persist-members";
import { prepareImportRowsForExecute } from "./preflight-recheck";
import {
  explainProductionLivePayloadMismatch,
  isApprovedProductionLivePayload,
} from "./production-live-authorization";
import { clearIneligibleImportSelection } from "./selection";
import type { ImportRow } from "./types";

const root = dirname(fileURLToPath(import.meta.url));

function envelope(rows: ImportRow[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    version: 2,
    mapping: suggestColumnMapping(["Prezime", "Ime", "Sifra"]),
    corrections: [],
    rows,
    decisions: { pairs: {}, clusters: {}, rows: {} },
    recommendations: {},
    ...extra,
  });
}

async function approvedRows() {
  const buf = readFileSync(join(root, "__fixtures__/wiz2-live-candidates.xlsx"));
  const sheet = await parseImportFile(buf, "wiz2-live-candidates.xlsx");
  return clearIneligibleImportSelection(
    buildImportRows(sheet, suggestColumnMapping(sheet.headers), [])
  );
}

function payloadsOf(rows: ImportRow[]) {
  const resolved = prepareResolvedMemberPayload({
    rows,
    decisions: { pairs: {}, clusters: {}, rows: {} },
    existingMembers: [],
    recommendations: {},
  });
  assert.equal(resolved.assessment.admitPayload, true);
  const prepared = prepareImportRowsForExecute(resolved.rows, [], {
    rosterComplete: true,
  });
  const plan = persistImportMembersBatch({
    clubId: "club",
    rows: prepared.rows,
    mode: "live",
  });
  return plan.outcomes
    .filter((outcome) => outcome.payload != null)
    .map((outcome) => ({ payload: outcome.payload! }));
}

test("a client email is removed when the workbook has no email column", async () => {
  const rows = (await approvedRows()).map((row) => ({
    ...row,
    mapped: { ...row.mapped, email: "injected@example.test" },
  }));
  const parsed = parseManualResolutionEnvelope(envelope(rows));
  if (parsed.ok === false) throw new Error(parsed.message);
  assert.equal(parsed.version, 2);
  assert.equal(parsed.rows.length, 2);
  assert.ok(parsed.rows.every((row) => row.mapped.email == null));
  const items = payloadsOf(parsed.rows);
  assert.equal(items.length, 2);
  assert.ok(items.every((item) => item.payload.email_disposition === "none"));
  assert.equal(isApprovedProductionLivePayload(items), true);
  assert.equal(explainProductionLivePayloadMismatch(items), null);
});

test("an explicit email correction is kept and fails the legacy allowlist", async () => {
  const rows = await approvedRows();
  const parsed = parseManualResolutionEnvelope(
    envelope(rows, {
      corrections: [
        { rowNumber: 2, field: "email", value: "lara@example.test" },
        { rowNumber: 3, field: "email", value: "niko@example.test" },
      ],
    })
  );
  if (parsed.ok === false) throw new Error(parsed.message);
  assert.equal(parsed.rows.find((row) => row.rowNumber === 2)?.mapped.email, "lara@example.test");
  const items = payloadsOf(parsed.rows);
  assert.equal(isApprovedProductionLivePayload(items), false);
  assert.equal(explainProductionLivePayloadMismatch(items), "EMAIL_DISPOSITION");
});

test("a mapped email column survives and is not taken from the client mapped object", async () => {
  const rows = (await approvedRows()).map((row) => ({
    ...row,
    source: { ...row.source, "E-mail": "member@example.test" },
    mapped: { ...row.mapped, email: null },
  }));
  const parsed = parseManualResolutionEnvelope(
    envelope(rows, {
      mapping: {
        ...suggestColumnMapping(["Prezime", "Ime", "Sifra"]),
        email: "E-mail",
      },
    })
  );
  if (parsed.ok === false) throw new Error(parsed.message);
  assert.ok(parsed.rows.every((row) => row.mapped.email === "member@example.test"));
  const items = payloadsOf(parsed.rows);
  assert.equal(explainProductionLivePayloadMismatch(items), "EMAIL_DISPOSITION");
  const again = parseManualResolutionEnvelope(
    envelope(rows, {
      mapping: {
        ...suggestColumnMapping(["Prezime", "Ime", "Sifra"]),
        email: "E-mail",
      },
      confirmationFingerprint: parsed.fingerprint,
    })
  );
  if (again.ok === false) throw new Error(again.message);
  assert.equal(again.fingerprint, parsed.fingerprint);
  assert.equal(again.confirmationFingerprint, parsed.fingerprint);
});

test("a mapping to a missing column is rejected", async () => {
  const rows = await approvedRows();
  const parsed = parseManualResolutionEnvelope(
    envelope(rows, { mapping: { email: "E-mail" } })
  );
  assert.equal(parsed.ok, false);
});

test("the same canonical plan has one fingerprint and a correction changes it", async () => {
  const rows = await approvedRows();
  const first = parseManualResolutionEnvelope(envelope(rows));
  const second = parseManualResolutionEnvelope(envelope(rows));
  const changed = parseManualResolutionEnvelope(
    envelope(rows, {
      corrections: [{ rowNumber: 2, field: "phone", value: "091000000" }],
    })
  );
  if (first.ok === false || second.ok === false || changed.ok === false) {
    throw new Error("expected canonical envelopes");
  }
  assert.equal(first.fingerprint, second.fingerprint);
  assert.notEqual(changed.fingerprint, first.fingerprint);
});

test("the canonical fingerprint is SHA-256 of the stable plan", () => {
  for (const sample of ["", "abc", "Prezime,Ime,Šifra"]) {
    assert.equal(
      sha256Hex(sample),
      createHash("sha256").update(sample).digest("hex")
    );
  }
});

test("general member import stays off unless the flag is exactly 1", () => {
  assert.deepEqual(readGeneralMemberImportMode({}), {
    enabled: false,
    emergencyStop: false,
  });
  assert.equal(
    readGeneralMemberImportMode({ ABASA_GENERAL_MEMBER_IMPORT: "true" }).enabled,
    false
  );
  assert.equal(
    readGeneralMemberImportMode({ ABASA_GENERAL_MEMBER_IMPORT: "1" }).enabled,
    true
  );
  assert.equal(
    readGeneralMemberImportMode({
      ABASA_GENERAL_MEMBER_IMPORT: "1",
      ABASA_MEMBER_IMPORT_EMERGENCY_STOP: "1",
    }).emergencyStop,
    true
  );
});

test("emergency stop beats both live modes and general mode does not need the legacy window", () => {
  const host = { trustedHostPassed: true, environmentMatched: true };
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: true, emergencyStop: true },
      ...host,
      legacyActive: true,
    }),
    "emergency_stop"
  );
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: true, emergencyStop: false },
      ...host,
      legacyActive: false,
    }),
    "general"
  );
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: false, emergencyStop: false },
      ...host,
      legacyActive: true,
    }),
    "legacy"
  );
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: true, emergencyStop: false },
      trustedHostPassed: false,
      environmentMatched: true,
      legacyActive: false,
    }),
    "refused"
  );
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: false, emergencyStop: false },
      ...host,
      legacyActive: false,
    }),
    "refused"
  );
});
