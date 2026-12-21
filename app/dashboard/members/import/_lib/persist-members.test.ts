/**
 * Synthetic tests for Members Import 1.4 persist-members (gated; no network).
 * Run: npx tsx --test app/dashboard/members/import/_lib/persist-members.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createImportRunId } from "./idempotency";
import {
  IMPORT_AUTHORIZATION_EXPIRED_MESSAGE,
  IMPORT_CLIENT_FAILURE_MESSAGE,
  sanitizeImportClientMessage,
} from "./import-error-text";
import {
  IMPORT_MEMBERS_BATCH_MAX_ROWS,
  applyUniqueConstraintFailure,
  blankIdentityToNull,
  buildImportMemberPayload,
  buildImportMembersBatchRpcArgs,
  interpretImportMembersBatchRpcResult,
  invokeImportMembersBatchLive,
  mapUniqueConstraintError,
  persistImportMembersBatch,
  planImportMemberLiveRetryItems,
} from "./persist-members";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportRow,
  type ParentImportPlan,
} from "./types";

const CLUB_ID = "00000000-0000-4000-8000-000000000101";

const deferredParent: ParentImportPlan = {
  raw: null,
  status: "deferred",
  note: "Parents not inserted while gated.",
  willCreateAuthUser: false,
};

function baseMapped(
  overrides: Partial<ImportRow["mapped"]> = {}
): ImportRow["mapped"] {
  return {
    external_code: "S-100",
    first_name: "Ana",
    last_name: "Horvat",
    parent_names_raw: null,
    date_of_birth: "2012-01-01",
    gender: "ženski",
    oib: "01234567890",
    phone: "+38591111111",
    address: "Ulica kneza Branimira 1, Zagreb",
    email: "ana.horvat@example.test",
    nameParse: {
      firstName: "Ana",
      lastName: "Horvat",
      ambiguous: false,
      raw: "Horvat Ana",
    },
    ...overrides,
  };
}

function makeRow(partial: Partial<ImportRow> & { rowNumber: number }): ImportRow {
  return {
    source: {},
    mapped: baseMapped(),
    issues: [],
    duplicateClass: "NEW",
    matches: [],
    plannedAction: "import_as_new",
    parentPlan: deferredParent,
    schemaUnsupported: [],
    selected: true,
    ...partial,
  };
}

describe("persist-members gate + payload shape", () => {
  it("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });

  it("rejects manipulated EXACT_MATCH / POSSIBLE_DUPLICATE even when selected", () => {
    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      mode: "dry_run",
      rows: [
        makeRow({
          rowNumber: 1,
          duplicateClass: "EXACT_MATCH",
          plannedAction: "import_as_new",
          selected: true,
        }),
        makeRow({
          rowNumber: 2,
          duplicateClass: "POSSIBLE_DUPLICATE",
          plannedAction: "import_as_new",
          selected: true,
        }),
        makeRow({
          rowNumber: 3,
          duplicateClass: "NEW",
          plannedAction: "import_as_new",
          selected: true,
          parentPlan: {
            raw: "A i B",
            status: "review",
            note: "Parent review; willCreateAuthUser=false; never sends invitations.",
            willCreateAuthUser: false,
          },
        }),
      ],
    });
    assert.equal(result.persisted, false);
    assert.equal(result.outcomes[0]?.payload, null);
    assert.equal(result.outcomes[1]?.payload, null);
    assert.ok(result.outcomes[2]?.payload);
    assert.match(result.outcomes[0]?.detail ?? "", /EXACT_MATCH/);
    assert.match(result.outcomes[1]?.detail ?? "", /POSSIBLE_DUPLICATE/);
  });

  it("blankIdentityToNull maps blank identity to null", () => {
    assert.equal(blankIdentityToNull(""), null);
    assert.equal(blankIdentityToNull("   "), null);
    assert.equal(blankIdentityToNull(null), null);
    assert.equal(blankIdentityToNull(undefined), null);
    assert.equal(blankIdentityToNull("S-1"), "S-1");
  });

  it("buildImportMemberPayload shape: null blanks, active true, OIB string zeros, Croatian chars", () => {
    const row = makeRow({
      rowNumber: 1,
      mapped: baseMapped({
        external_code: "  ",
        oib: "00000000001",
        first_name: "Šime",
        last_name: "Đurić",
        address: "Čakovec, Kaštelanska 2",
        email: "  ",
        phone: null,
      }),
    });

    const payload = buildImportMemberPayload(row, CLUB_ID);

    assert.equal(payload.club_id, CLUB_ID);
    assert.equal(payload.external_code, null);
    assert.equal(payload.oib, "00000000001");
    assert.equal(typeof payload.oib, "string");
    assert.notEqual(String(Number(payload.oib)), payload.oib);
    assert.equal(payload.first_name, "Šime");
    assert.equal(payload.last_name, "Đurić");
    assert.equal(payload.address, "Čakovec, Kaštelanska 2");
    assert.equal(payload.email, null);
    assert.equal(payload.family_contact_email, null);
    assert.equal(payload.email_disposition, "none");
    assert.equal(payload.phone, null);
    assert.equal(payload.active, true);
    assert.deepEqual(Object.keys(payload).sort(), [
      "active",
      "address",
      "club_id",
      "date_of_birth",
      "email",
      "email_disposition",
      "external_code",
      "family_contact_email",
      "first_name",
      "gender",
      "last_name",
      "oib",
      "phone",
    ]);
  });

  it("prefers pipeline emailDisposition over selected-only reclassification", () => {
    // Sibling deselected/omitted: alone this email looks unique, but preview
    // already classified it as family_contact across the full workbook.
    const row = makeRow({
      rowNumber: 1,
      mapped: baseMapped({
        email: "parent.shared@example.test",
        first_name: "Ana",
        last_name: "Sibling",
        external_code: "S-1",
        oib: "10000000001",
      }),
      emailDisposition: {
        disposition: "family_contact",
        sourceEmail: "parent.shared@example.test",
        normalizedEmail: "parent.shared@example.test",
        sharedBatchCount: 2,
        reportNote:
          "Shared-in-batch email (2 rows) → members.family_contact_email; members.email set null explicitly (not a silent discard). Source preserved: parent.shared@example.test.",
      },
    });

    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows: [row],
      mode: "dry_run",
    });

    assert.equal(result.outcomes[0]?.payload?.email_disposition, "family_contact");
    assert.equal(result.outcomes[0]?.payload?.email, null);
    assert.equal(
      result.outcomes[0]?.payload?.family_contact_email,
      "parent.shared@example.test"
    );
  });

  it("rejects mismatched client emailDisposition and reclassifies from mapped.email", () => {
    const row = makeRow({
      rowNumber: 1,
      mapped: baseMapped({
        email: "real.member@example.test",
        first_name: "Ana",
        last_name: "Solo",
        external_code: "S-9",
        oib: "10000000009",
      }),
      emailDisposition: {
        disposition: "family_contact",
        sourceEmail: "attacker@example.test",
        normalizedEmail: "attacker@example.test",
        sharedBatchCount: 2,
        reportNote: "stale/altered",
      },
    });

    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows: [row],
      mode: "dry_run",
    });

    assert.equal(result.outcomes[0]?.payload?.email_disposition, "member_email");
    assert.equal(result.outcomes[0]?.payload?.email, "real.member@example.test");
    assert.equal(result.outcomes[0]?.payload?.family_contact_email, null);
  });

  it("planImportMemberLiveRetryItems includes selected rows even when EXACT_MATCH", () => {
    const row = makeRow({
      rowNumber: 1,
      plannedAction: "update_existing_unavailable",
      duplicateClass: "EXACT_MATCH",
      mapped: baseMapped({
        email: "already.imported@example.test",
        first_name: "Ana",
        last_name: "Imported",
        external_code: "S-1",
        oib: "10000000001",
      }),
    });

    const items = planImportMemberLiveRetryItems({
      clubId: CLUB_ID,
      rows: [row],
    });

    assert.equal(items.length, 1);
    assert.equal(items[0]?.rowNumber, 1);
    assert.equal(items[0]?.payload.first_name, "Ana");
    assert.equal(items[0]?.payload.email, "already.imported@example.test");
  });

  it("planImportMemberLiveRetryItems keeps shared emails as family_contact", () => {
    const shared = "parent.shared@example.test";
    const rows = [
      makeRow({
        rowNumber: 1,
        plannedAction: "update_existing_unavailable",
        duplicateClass: "EXACT_MATCH",
        mapped: baseMapped({
          email: shared,
          first_name: "Ana",
          last_name: "Sibling",
          external_code: "S-1",
          oib: "10000000001",
        }),
      }),
      makeRow({
        rowNumber: 2,
        plannedAction: "update_existing_unavailable",
        duplicateClass: "EXACT_MATCH",
        mapped: baseMapped({
          email: shared,
          first_name: "Marko",
          last_name: "Sibling",
          external_code: "S-2",
          oib: "10000000002",
        }),
      }),
    ];

    const items = planImportMemberLiveRetryItems({ clubId: CLUB_ID, rows });
    assert.equal(items.length, 2);
    assert.equal(items[0]?.payload.email_disposition, "family_contact");
    assert.equal(items[0]?.payload.email, null);
    assert.equal(items[0]?.payload.family_contact_email, shared);
    assert.equal(items[1]?.payload.email_disposition, "family_contact");
  });

  it("batch shared email → family_contact disposition on dry-run payloads", () => {
    const shared = "parent.shared@example.test";
    const rows = [
      makeRow({
        rowNumber: 1,
        mapped: baseMapped({
          email: shared,
          first_name: "Ana",
          last_name: "Sibling",
          external_code: "S-1",
          oib: "10000000001",
        }),
      }),
      makeRow({
        rowNumber: 2,
        mapped: baseMapped({
          email: shared,
          first_name: "Marko",
          last_name: "Sibling",
          external_code: "S-2",
          oib: "10000000002",
        }),
      }),
      makeRow({
        rowNumber: 3,
        mapped: baseMapped({
          email: "solo.member@example.test",
          first_name: "Iva",
          last_name: "Solo",
          external_code: "S-3",
          oib: "10000000003",
        }),
      }),
    ];

    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows,
      mode: "dry_run",
    });

    assert.equal(result.persisted, false);
    assert.equal(result.outcomes[0]?.payload?.email_disposition, "family_contact");
    assert.equal(result.outcomes[0]?.payload?.email, null);
    assert.equal(
      result.outcomes[0]?.payload?.family_contact_email,
      shared
    );
    assert.equal(result.outcomes[1]?.payload?.email_disposition, "family_contact");
    assert.equal(result.outcomes[1]?.payload?.email, null);
    assert.equal(result.outcomes[2]?.payload?.email_disposition, "member_email");
    assert.equal(result.outcomes[2]?.payload?.email, "solo.member@example.test");
    assert.equal(result.outcomes[2]?.payload?.family_contact_email, null);
    assert.match(result.outcomes[0]?.detail ?? "", /not a silent discard/i);
  });

  it("persistImportMembersBatch dry-runs with persisted:false and would-be payloads", () => {
    const rows = [
      makeRow({ rowNumber: 1 }),
      makeRow({
        rowNumber: 2,
        plannedAction: "skip",
        duplicateClass: "EXACT_MATCH",
      }),
      makeRow({ rowNumber: 3, selected: false }),
    ];

    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows,
      mode: "live", // coerced while gate false
    });

    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
    assert.equal(result.persisted, false);
    assert.equal(result.mode, "dry_run");
    assert.equal(result.outcomes.length, 3);

    assert.equal(result.outcomes[0]?.status, "dry_run");
    assert.equal(result.outcomes[0]?.persisted, false);
    assert.ok(result.outcomes[0]?.payload);
    assert.equal(result.outcomes[0]?.payload?.club_id, CLUB_ID);
    assert.equal(result.outcomes[0]?.payload?.active, true);
    assert.equal(result.outcomes[0]?.payload?.oib, "01234567890");

    assert.equal(result.outcomes[1]?.status, "skipped");
    assert.equal(result.outcomes[1]?.payload, null);
    assert.equal(result.outcomes[2]?.status, "skipped");

    assert.match(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
    assert.match(result.message, /never createMember/i);
    assert.match(result.message, /members_email_key/i);
    assert.match(result.message, /server-derived club_id/i);
  });

  it("disabled_production mode stays disabled_production and never persists", () => {
    const result = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows: [makeRow({ rowNumber: 9 })],
      mode: "disabled_production",
    });
    assert.equal(result.mode, "disabled_production");
    assert.equal(result.persisted, false);
    assert.equal(result.outcomes[0]?.persisted, false);
    assert.equal(result.outcomes[0]?.status, "dry_run");
  });
});

describe("unique constraint mapping (never strip email)", () => {
  it("maps OIB / external_code / email / unknown identity violations", () => {
    assert.equal(mapUniqueConstraintError({ code: "23503" }), null);

    const oib = mapUniqueConstraintError({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "idx_members_club_oib_unique"',
      details: "Key (club_id, oib)=(...)",
    });
    assert.equal(oib?.constraint, "oib");

    const code = mapUniqueConstraintError({
      code: "23505",
      constraint: "idx_members_club_external_code_unique",
      message: "duplicate key",
    });
    assert.equal(code?.constraint, "external_code");

    const email = mapUniqueConstraintError({
      code: "23505",
      constraint: "members_email_key",
      message: "duplicate key value violates unique constraint",
    });
    assert.equal(email?.constraint, "email");
    assert.match(email?.message ?? "", /members_email_key/i);
    assert.match(email?.message ?? "", /not stripped/i);

    const other = mapUniqueConstraintError({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "members_something"',
    });
    assert.equal(other?.constraint, "identity");
    assert.match(other?.message ?? "", /email was not modified/i);
  });

  it("applyUniqueConstraintFailure keeps payload email intact", () => {
    const planned = persistImportMembersBatch({
      clubId: CLUB_ID,
      rows: [makeRow({ rowNumber: 4 })],
      mode: "dry_run",
    }).outcomes[0];

    assert.ok(planned?.payload);
    const emailBefore = planned.payload.email;

    const failed = applyUniqueConstraintFailure(planned, {
      code: "23505",
      constraint: "members_email_key",
      message: "duplicate key",
    });

    assert.equal(failed.status, "failed");
    assert.equal(failed.persisted, false);
    assert.equal(failed.constraint, "email");
    assert.equal(failed.payload?.email, emailBefore);
    assert.notEqual(failed.payload?.email, null);
  });
});

describe("1.6 RPC arg builder + gated invoke", () => {
  it("buildImportMembersBatchRpcArgs omits club_id and attaches fingerprint", () => {
    const payload = buildImportMemberPayload(makeRow({ rowNumber: 1 }), CLUB_ID);
    const args = buildImportMembersBatchRpcArgs({
      runId: createImportRunId(),
      clubId: CLUB_ID,
      items: [{ rowNumber: 1, payload }],
    });

    assert.equal(args.p_rows.length, 1);
    assert.equal("club_id" in args.p_rows[0]!, false);
    assert.equal(args.p_rows[0]!.row_number, 1);
    assert.equal(args.p_rows[0]!.family_contact_email, null);
    assert.match(args.p_payload_fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(IMPORT_MEMBERS_BATCH_MAX_ROWS, 500);
  });

  it("buildImportMembersBatchRpcArgs rejects over-cap batches", () => {
    const payload = buildImportMemberPayload(makeRow({ rowNumber: 1 }), CLUB_ID);
    const items = Array.from({ length: IMPORT_MEMBERS_BATCH_MAX_ROWS + 1 }, (_, i) => ({
      rowNumber: i + 1,
      payload,
    }));
    assert.throws(
      () =>
        buildImportMembersBatchRpcArgs({
          runId: createImportRunId(),
          clubId: CLUB_ID,
          items,
        }),
      /cap of 500/
    );
  });

  it("invokeImportMembersBatchLive never calls rpcClient while gated", async () => {
    let called = false;
    const result = await invokeImportMembersBatchLive({
      args: {
        p_run_id: createImportRunId(),
        p_rows: [],
        p_payload_fingerprint: "b".repeat(64),
      },
      rpcClient: {
        rpc: async () => {
          called = true;
          return { data: null, error: null };
        },
      },
    });
    assert.equal(called, false);
    assert.equal(result.persisted, false);
    assert.equal(result.code, "writes_disabled");
  });

  it("interpretImportMembersBatchRpcResult preserves RPC failure codes", () => {
    const mismatch = interpretImportMembersBatchRpcResult({
      data: {
        ok: false,
        code: "fingerprint_mismatch",
        message: "Client fingerprint does not match server recompute from p_rows.",
      },
      error: null,
    });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.persisted, false);
    assert.equal(mismatch.code, "fingerprint_mismatch");
    assert.match(mismatch.message, /fingerprint/i);

    const inProgress = interpretImportMembersBatchRpcResult({
      data: { ok: false, code: "in_progress", message: "Run still pending." },
      error: null,
    });
    assert.equal(inProgress.code, "in_progress");

    const expired = interpretImportMembersBatchRpcResult({
      data: {
        ok: false,
        code: "club_authorization_expired",
        message: "duplicate key value violates unique constraint \"members_email_key\"",
        detail: "Key (email)=(hidden@example.test) already exists.",
      },
      error: null,
    });
    assert.equal(expired.ok, false);
    assert.equal(expired.persisted, false);
    assert.equal(expired.code, "club_authorization_expired");
    assert.equal(expired.message, IMPORT_AUTHORIZATION_EXPIRED_MESSAGE);
    assert.doesNotMatch(JSON.stringify(expired.rpcResult), /hidden@example\.test/);

    const ok = interpretImportMembersBatchRpcResult({
      data: { ok: true, code: "completed", message: "done", inserted: 2 },
      error: null,
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.persisted, true);
    assert.equal(ok.code, "completed");
  });

  it("drops SQLERRM and PostgREST diagnostics from the client result", () => {
    const leaked = interpretImportMembersBatchRpcResult({
      data: {
        ok: false,
        code: "unique_violation",
        message:
          'duplicate key value violates unique constraint "members_email_key"',
        detail: "Key (email)=(hidden@example.test) already exists.",
        error_code: "23505",
        run_id: "550e8400-e29b-41d4-a716-446655440000",
        imported_count: 0,
      },
      error: null,
    });
    assert.equal(leaked.code, "unique_violation");
    assert.equal(leaked.message, IMPORT_CLIENT_FAILURE_MESSAGE);
    assert.equal(leaked.persisted, false);
    const raw = JSON.stringify(leaked.rpcResult);
    assert.doesNotMatch(raw, /hidden@example\.test/);
    assert.doesNotMatch(raw, /members_email_key/);
    assert.doesNotMatch(raw, /"detail"/);
    assert.doesNotMatch(raw, /error_code/);

    const transport = interpretImportMembersBatchRpcResult({
      data: null,
      error: {
        code: "22P02",
        message: 'invalid input syntax for type integer: "not-a-row"',
      },
    });
    assert.equal(transport.code, "import_failed");
    assert.equal(transport.message, IMPORT_CLIENT_FAILURE_MESSAGE);
    assert.doesNotMatch(transport.message, /not-a-row/);

    const safe = interpretImportMembersBatchRpcResult({
      data: {
        ok: false,
        code: "fingerprint_mismatch",
        message: "Client fingerprint does not match server recompute from p_rows.",
        run_id: "550e8400-e29b-41d4-a716-446655440000",
      },
      error: null,
    });
    assert.equal(safe.code, "fingerprint_mismatch");
    assert.match(safe.message, /fingerprint/i);

    assert.equal(
      sanitizeImportClientMessage("new row violates row-level security policy"),
      IMPORT_CLIENT_FAILURE_MESSAGE
    );
    assert.equal(
      sanitizeImportClientMessage(
        "Client fingerprint does not match server recompute from p_rows."
      ),
      "Client fingerprint does not match server recompute from p_rows."
    );
  });
});

describe("source hygiene", () => {
  it("persist-members module source never calls createMember or auth.admin", async () => {
    const fs = await import("node:fs/promises");
    const { fileURLToPath } = await import("node:url");
    const path = await import("node:path");
    const file = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "persist-members.ts"
    );
    const src = await fs.readFile(file, "utf8");
    // No executable createMember / auth.admin call sites (comments may mention them).
    assert.equal(/\bcreateMember\s*\(/.test(src), false);
    assert.equal(/\bauth\s*\.\s*admin\s*\./.test(src), false);
    assert.equal(/from\s+["'].*actions["']/.test(src), false);
    assert.match(src, /NEVER call createMember/);
    assert.match(src, /members_email_key/);
  });
});
