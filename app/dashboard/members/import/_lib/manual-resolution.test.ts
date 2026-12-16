/**
 * Synthetic manual-resolution tests. No real workbook, no PII.
 * Run: npx --yes tsx --test app/dashboard/members/import/_lib/manual-resolution.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { executeMemberImport } from "./execute";
import { applyColumnMapping, suggestColumnMapping } from "./column-mapping";
import {
  acceptedAutoSafeRecommendations,
  acceptedOwnerReviewRecommendations,
  claimsAfterBulkUndo,
  claimsForAcceptedOwnerReview,
  retainUneditedBulkUndo,
  revertBulkPairDecisions,
  applyOwnerReviewProposals,
  applySafeDuplicateRecommendations,
  assessManualResolution,
  isApplicableAutoSafePair,
  classifyDuplicatePairResolution,
  emptyManualResolutionDecisions,
  parseManualResolutionEnvelope,
  prepareResolvedMemberPayload,
  recommendDuplicateKeeper,
  type ManualResolutionDecisions,
  type OwnerRowStatus,
} from "./manual-resolution";
import { maskEmail, maskOib, maskPhone, summarizePreview } from "./pipeline";
import { persistImportMembersBatch } from "./persist-members";
import { planParentImport } from "./parents";
import { prepareImportRowsForExecute } from "./preflight-recheck";
import { isMemberImportRowEligible } from "./selection";
import { validateMappedRow } from "./validate";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportRow,
  type MappedImportValues,
} from "./types";
import type { ExistingMemberCandidate } from "./duplicates";

const SYNTHETIC_OIB = "12345678903";
const OTHER_OIB = "23456789013";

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

function row(params: {
  rowNumber: number;
  mapped: MappedImportValues;
  selected?: boolean;
  parentRaw?: string | null;
}): ImportRow {
  const parentPlan = planParentImport(
    params.parentRaw ?? params.mapped.parent_names_raw,
    params.mapped.email,
    params.mapped.phone
  );
  return {
    rowNumber: params.rowNumber,
    source: {},
    mapped: params.mapped,
    issues: [],
    duplicateClass: "NEW",
    matches: [],
    plannedAction: "import_as_new",
    parentPlan,
    schemaUnsupported: [],
    selected: params.selected ?? true,
  };
}

function decisions(
  partial: Partial<ManualResolutionDecisions> = {}
): ManualResolutionDecisions {
  return {
    pairs: partial.pairs ?? {},
    clusters: partial.clusters ?? {},
    rows: partial.rows ?? {},
  };
}

function status(
  value: OwnerRowStatus,
  note: ManualResolutionDecisions["rows"][string]["note"] = null
) {
  return { status: value, note };
}

const newAna = (rowNumber: number, selected = true) =>
  row({
    rowNumber,
    selected,
    mapped: mapped({
      first_name: "Ana",
      last_name: "Horvat",
      date_of_birth: `201${rowNumber % 8}-01-0${(rowNumber % 8) + 1}`,
      external_code: `S-${rowNumber}`,
      email: `ana.${rowNumber}@example.test`,
      parent_names_raw: "Horvat Iva",
    }),
  });

describe("manual resolution", () => {
  it("keeps verified New candidates eligible, including parent-review rows", () => {
    const parentReview = row({
      rowNumber: 9,
      parentRaw: "Horvat Iva i Horvat Marko",
      mapped: mapped({
        first_name: "Nika",
        last_name: "Babic",
        date_of_birth: "2013-04-04",
        email: "nika@example.test",
        parent_names_raw: "Horvat Iva i Horvat Marko",
      }),
    });
    assert.equal(parentReview.parentPlan.status, "review");
    assert.equal(parentReview.parentPlan.willCreateAuthUser, false);

    const rows = [newAna(2), newAna(3), newAna(4), parentReview];
    const assessment = assessManualResolution(
      rows,
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(assessment.rejected, false);
    assert.equal(assessment.confirmBlocked, false);
    assert.equal(assessment.admitPayload, true);
    assert.deepEqual(assessment.admittedRowNumbers, [2, 3, 4, 9]);
    assert.equal(assessment.counts.includedNewCandidates, 4);
    assert.equal(assessment.counts.finalMemberCandidateCount, 4);
    assert.equal(assessment.counts.includedResolvedDuplicateKeepers, 0);
  });

  it("leaves possible matches excluded until the owner resolves them", () => {
    const left = row({
      rowNumber: 10,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        phone: "0911111111",
        email: "mia.full@example.test",
        address: "Ulica 1",
      }),
    });
    const right = row({
      rowNumber: 11,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
      }),
    });
    const existing: ExistingMemberCandidate = {
      id: 50,
      first_name: "Teo",
      last_name: "Novak",
      email: "teo@example.test",
      phone: null,
      date_of_birth: "2009-09-09",
      oib: null,
      external_code: null,
    };
    const soft = row({
      rowNumber: 12,
      selected: false,
      mapped: mapped({
        first_name: "Teo",
        last_name: "Novak",
        date_of_birth: "2016-06-06",
        email: "teo@example.test",
      }),
    });
    const assessment = assessManualResolution(
      [left, right, soft, newAna(2)],
      emptyManualResolutionDecisions(),
      [existing]
    );
    assert.equal(assessment.pairs.length, 1);
    assert.equal(assessment.confirmBlocked, true);
    assert.equal(assessment.admitPayload, false);
    assert.deepEqual(assessment.admittedRowNumbers, []);
    assert.ok(assessment.pairs[0]!.recommendation);
    assert.equal(
      assessment.outcomes.find((item) => item.rowNumber === 12)?.outcome,
      "excluded_possible"
    );
    assert.equal(assessment.counts.includedResolvedDuplicateKeepers, 0);
  });

  it("admits exactly one keeper for a pair", () => {
    const pair = duplicatePair(10, 11);
    const keepLeft = assessManualResolution(
      pair,
      decisions({ pairs: { "10-11": "keep_left" } }),
      []
    );
    assert.equal(keepLeft.admitPayload, true);
    assert.deepEqual(keepLeft.admittedRowNumbers, [10]);
    assert.equal(keepLeft.counts.includedResolvedDuplicateKeepers, 1);
    assert.equal(keepLeft.counts.excludedDuplicateRows, 1);

    const keepRight = assessManualResolution(
      pair,
      decisions({ pairs: { "10-11": "keep_right" } }),
      []
    );
    assert.deepEqual(keepRight.admittedRowNumbers, [11]);
    assert.equal(
      keepRight.admittedRowNumbers.includes(10) &&
        keepRight.admittedRowNumbers.includes(11),
      false
    );
  });

  it("rejects a payload that would include both rows of a pair", () => {
    const pair = duplicatePair(10, 11).map((entry) => ({
      ...entry,
      selected: true,
    }));
    const bothSelected = assessManualResolution(
      pair,
      decisions({ pairs: { "10-11": "keep_left" } }),
      []
    );
    assert.equal(bothSelected.rejected, true);
    assert.equal(bothSelected.admitPayload, false);
    assert.deepEqual(bothSelected.admittedRowNumbers, []);

    const bothIncluded = assessManualResolution(
      duplicatePair(10, 11),
      decisions({
        pairs: { "10-11": "keep_left" },
        rows: {
          "11": status("include_as_member"),
        },
      }),
      []
    );
    assert.equal(bothIncluded.rejected, true);
    assert.equal(bothIncluded.admitPayload, false);
    const prepared = prepareResolvedMemberPayload({
      rows: pair,
      decisions: decisions({ pairs: { "10-11": "keep_left" } }),
    });
    assert.equal(prepared.rows.length, 0);
  });

  it("exclude-both keeps both rows out and does not block confirm", () => {
    const assessment = assessManualResolution(
      [...duplicatePair(10, 11), newAna(2)],
      decisions({ pairs: { "10-11": "exclude_both" } }),
      []
    );
    assert.equal(assessment.confirmBlocked, false);
    assert.equal(assessment.admitPayload, true);
    assert.deepEqual(assessment.admittedRowNumbers, [2]);
    assert.equal(assessment.counts.excludedDuplicateRows, 2);
    assert.equal(assessment.counts.includedResolvedDuplicateKeepers, 0);
  });

  it("needs manual review blocks confirm and admits nobody from that pair", () => {
    const assessment = assessManualResolution(
      [...duplicatePair(10, 11), newAna(2)],
      decisions({ pairs: { "10-11": "needs_manual_review" } }),
      []
    );
    assert.equal(assessment.confirmBlocked, true);
    assert.equal(assessment.admitPayload, false);
    assert.deepEqual(assessment.admittedRowNumbers, []);
    assert.equal(assessment.counts.needsManualReview, 2);
    assert.match(assessment.publicMessage, /needs manual review/i);
  });

  it("explicit non-member exclusion removes a row and stores only review metadata", () => {
    const rows = [newAna(2), newAna(3)];
    const assessment = assessManualResolution(
      rows,
      decisions({
        rows: { "3": status("exclude_non_member", "coach") },
      }),
      []
    );
    assert.deepEqual(assessment.admittedRowNumbers, [2]);
    assert.equal(assessment.counts.excludedNonMemberRows, 1);
    assert.equal(assessment.counts.includedNewCandidates, 1);
    const prepared = prepareResolvedMemberPayload({
      rows,
      decisions: decisions({
        rows: { "3": status("exclude_non_member", "staff") },
      }),
    });
    assert.equal(prepared.rows.length, 1);
    assert.equal(prepared.rows[0]!.rowNumber, 2);
    assert.equal(prepared.rows[0]!.parentPlan.willCreateAuthUser, false);
    assert.equal(
      "coachId" in prepared.rows[0]! || "staffRole" in prepared.rows[0]!,
      false
    );
  });

  it("does not classify staff or coaches from name, age, or contact fields", () => {
    const adult = row({
      rowNumber: 2,
      mapped: mapped({
        first_name: "Trener",
        last_name: "Kovac",
        date_of_birth: "1980-01-01",
        email: "trener@example.test",
        parent_names_raw: "Staff Kovac",
      }),
    });
    const child = row({
      rowNumber: 3,
      mapped: mapped({
        first_name: "Iva",
        last_name: "Kovac",
        date_of_birth: "2015-05-05",
        email: "iva@example.test",
      }),
    });
    const assessment = assessManualResolution(
      [adult, child],
      emptyManualResolutionDecisions(),
      []
    );
    assert.deepEqual(assessment.admittedRowNumbers, [2, 3]);
    assert.equal(assessment.counts.excludedNonMemberRows, 0);
    assert.equal(
      assessment.outcomes.some((item) => item.outcome === "excluded_non_member"),
      false
    );
    const source = readFileSync(
      "app/dashboard/members/import/_lib/manual-resolution.ts",
      "utf8"
    );
    assert.match(source, /Never infer a role/i);
    assert.doesNotMatch(source, /\bage\b/i);
    assert.doesNotMatch(source, /clanovi|abasa-duplicate-review|\.xlsx/i);
  });

  it("recalculates confirm counts after each owner decision", () => {
    const existing: ExistingMemberCandidate = {
      id: 7,
      first_name: "Lana",
      last_name: "Ivic",
      email: null,
      phone: null,
      date_of_birth: "2011-02-02",
      oib: null,
      external_code: null,
    };
    const softExisting: ExistingMemberCandidate = {
      id: 8,
      first_name: "Teo",
      last_name: "Novak",
      email: "teo@example.test",
      phone: null,
      date_of_birth: "2009-01-01",
      oib: null,
      external_code: null,
    };
    const rows = [
      newAna(2),
      newAna(3),
      newAna(4),
      newAna(5),
      ...duplicatePair(10, 11),
      ...oibConflictPair(20, 21),
      row({
        rowNumber: 30,
        selected: false,
        mapped: mapped({ first_name: null, last_name: "Missing" }),
      }),
      row({
        rowNumber: 40,
        selected: false,
        mapped: mapped({
          first_name: "Lana",
          last_name: "Ivic",
          date_of_birth: "2011-02-02",
        }),
      }),
      row({
        rowNumber: 50,
        selected: false,
        mapped: mapped({
          first_name: "Teo",
          last_name: "Novak",
          date_of_birth: "2016-06-06",
          email: "teo@example.test",
        }),
      }),
    ];
    const resolved = assessManualResolution(
      rows,
      decisions({
        pairs: { "10-11": "keep_left", "20-21": "exclude_both" },
        rows: {
          "4": status("exclude_non_member", "administrator"),
          "5": status("exclude_as_duplicate"),
        },
      }),
      [existing, softExisting]
    );
    assert.equal(resolved.confirmBlocked, false);
    assert.equal(resolved.counts.includedNewCandidates, 2);
    assert.equal(resolved.counts.includedResolvedDuplicateKeepers, 1);
    assert.equal(resolved.counts.excludedDuplicateRows, 1 + 2 + 1);
    assert.equal(resolved.counts.excludedNonMemberRows, 1);
    assert.equal(resolved.counts.needsManualReview, 0);
    assert.equal(resolved.counts.invalid, 1);
    assert.equal(resolved.counts.excludedConfirmedMatches, 1);
    assert.equal(resolved.counts.excludedUnresolvedMatches, 1);
    assert.equal(resolved.counts.finalMemberCandidateCount, 3);

    const blocked = assessManualResolution(
      rows,
      decisions({
        pairs: { "10-11": "keep_left", "20-21": "exclude_both" },
        rows: {
          "2": status("needs_manual_review"),
          "4": status("exclude_non_member", "former_member"),
          "5": status("exclude_as_duplicate"),
        },
      }),
      [existing, softExisting]
    );
    assert.equal(blocked.confirmBlocked, true);
    assert.equal(blocked.counts.includedNewCandidates, 1);
    assert.equal(blocked.counts.needsManualReview, 1);
    assert.equal(blocked.counts.finalMemberCandidateCount, 2);
    assert.deepEqual(blocked.admittedRowNumbers, []);
  });

  it("rejects manipulated client state before a payload is assembled", () => {
    const invalid = row({
      rowNumber: 30,
      selected: true,
      mapped: mapped({ first_name: null, last_name: "Missing" }),
    });
    const forced = assessManualResolution(
      [invalid],
      decisions({ rows: { "30": status("include_as_member") } }),
      []
    );
    assert.equal(forced.rejected, true);
    assert.equal(forced.admitPayload, false);
    assert.equal(
      prepareResolvedMemberPayload({
        rows: [invalid],
        decisions: decisions({ rows: { "30": status("include_as_member") } }),
      }).rows.length,
      0
    );

    const unknownPair = assessManualResolution(
      [newAna(2)],
      decisions({ pairs: { "1-2": "keep_left" } }),
      []
    );
    assert.equal(unknownPair.rejected, true);

    const parsed = parseManualResolutionEnvelope(
      JSON.stringify({
        version: 1,
        rows: [
          {
            ...newAna(2),
            parentPlan: { ...newAna(2).parentPlan, willCreateAuthUser: true },
          },
        ],
        decisions: emptyManualResolutionDecisions(),
      })
    );
    assert.equal(parsed.ok, false);

    const bareArray = parseManualResolutionEnvelope(JSON.stringify([newAna(2)]));
    assert.equal(bareArray.ok, false);
    if (!bareArray.ok) {
      assert.match(bareArray.message, /manipulated|manual resolution/i);
    }
  });

  it("keeps a confirmed match excluded", () => {
    const existing: ExistingMemberCandidate = {
      id: 7,
      first_name: "Lana",
      last_name: "Ivic",
      email: null,
      phone: null,
      date_of_birth: "2011-02-02",
      oib: null,
      external_code: null,
    };
    const confirmed = row({
      rowNumber: 40,
      selected: false,
      mapped: mapped({
        first_name: "Lana",
        last_name: "Ivic",
        date_of_birth: "2011-02-02",
      }),
    });
    const quiet = assessManualResolution([confirmed, newAna(2)], emptyManualResolutionDecisions(), [
      existing,
    ]);
    assert.equal(quiet.admitPayload, true);
    assert.deepEqual(quiet.admittedRowNumbers, [2]);
    assert.equal(quiet.counts.excludedConfirmedMatches, 1);

    const forced = assessManualResolution(
      [{ ...confirmed, selected: true }, newAna(2)],
      decisions({ rows: { "40": status("include_as_member") } }),
      [existing]
    );
    assert.equal(forced.rejected, true);
    assert.equal(forced.admitPayload, false);
  });

  it("keeps an invalid row excluded", () => {
    const invalid = row({
      rowNumber: 30,
      selected: false,
      mapped: mapped({ first_name: null, last_name: "Missing" }),
    });
    const quiet = assessManualResolution(
      [invalid, newAna(2)],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(quiet.admitPayload, true);
    assert.deepEqual(quiet.admittedRowNumbers, [2]);
    assert.equal(quiet.counts.invalid, 1);

    const forced = assessManualResolution(
      [{ ...invalid, selected: true }],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(forced.rejected, true);
    assert.notEqual(
      forced.outcomes.find((item) => item.rowNumber === 30)?.outcome,
      "included_new"
    );
  });

  it("keeps parent creation deferred on admitted rows", () => {
    const parentReview = row({
      rowNumber: 9,
      parentRaw: "Horvat Iva i Horvat Marko",
      mapped: mapped({
        first_name: "Nika",
        last_name: "Babic",
        date_of_birth: "2013-04-04",
        email: "nika@example.test",
        parent_names_raw: "Horvat Iva i Horvat Marko",
      }),
    });
    const prepared = prepareResolvedMemberPayload({
      rows: [parentReview, newAna(2)],
      decisions: emptyManualResolutionDecisions(),
    });
    assert.equal(prepared.rows.length, 2);
    for (const admitted of prepared.rows) {
      assert.equal(admitted.parentPlan.willCreateAuthUser, false);
      assert.notEqual(admitted.parentPlan.status, "create_candidate");
      assert.notEqual(admitted.parentPlan.status, "link_existing");
    }
    assert.equal(
      prepared.rows.find((item) => item.rowNumber === 9)?.parentPlan.status,
      "review"
    );
  });

  it("never sets willCreateAuthUser and does not send invitations", () => {
    const prepared = prepareResolvedMemberPayload({
      rows: [newAna(2), ...duplicatePair(10, 11)],
      decisions: decisions({ pairs: { "10-11": "keep_right" } }),
    });
    for (const admitted of prepared.rows) {
      assert.equal(admitted.parentPlan.willCreateAuthUser, false);
    }
    const source = readFileSync(
      "app/dashboard/members/import/_lib/manual-resolution.ts",
      "utf8"
    );
    const ui = readFileSync(
      "app/dashboard/members/import/_components/ImportManualResolutionStep.tsx",
      "utf8"
    );
    for (const file of [source, ui]) {
      assert.doesNotMatch(file, /inviteUserByEmail|sendInvite|nodemailer|resend/i);
      assert.doesNotMatch(file, /createMember\s*\(/);
      assert.doesNotMatch(file, /willCreateAuthUser:\s*true/);
    }
  });

  it("leaves both write gates closed and does not persist", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
    const sql = readFileSync(
      "docs/migrations/members-import-1-6-bulk-rpc-draft.sql",
      "utf8"
    );
    assert.match(sql, /writes_enabled boolean not null default false/);

    const rows = [newAna(2), ...duplicatePair(10, 11)];
    const prepared = prepareResolvedMemberPayload({
      rows,
      decisions: decisions({ pairs: { "10-11": "keep_left" } }),
    });
    const recheck = prepareImportRowsForExecute(prepared.rows, [], {
      rosterComplete: true,
    });
    assert.equal(recheck.preflight.blockedRows.length, 0);
    assert.deepEqual(recheck.preflight.eligibleRowNumbers, [2, 10]);
    const result = executeMemberImport({
      clubId: "00000000-0000-4000-8000-0000000000aa",
      rows: recheck.rows,
      mode: "dry_run",
    });
    assert.equal(result.persisted, false);
    assert.equal(result.imported, 2);
    assert.equal(result.needsReview, 0);

    const rawKeeper = {
      ...duplicatePair(10, 11)[0]!,
      duplicateClass: "POSSIBLE_DUPLICATE" as const,
      plannedAction: "import_as_new" as const,
      selected: true,
    };
    const persisted = persistImportMembersBatch({
      clubId: "00000000-0000-4000-8000-0000000000aa",
      mode: "dry_run",
      rows: [rawKeeper],
    });
    assert.equal(persisted.persisted, false);
    assert.equal(persisted.outcomes[0]?.payload, null);
  });

  it("recommends a keeper only from non-conflicting source fields", () => {
    const [full, sparse] = duplicatePair(25, 54);
    assert.deepEqual(recommendDuplicateKeeper(full.mapped, sparse.mapped), {
      decision: "keep_left",
      basis: "more_complete",
    });
    const equivalent = assessManualResolution(
      [
        row({
          rowNumber: 8,
          selected: false,
          mapped: full.mapped,
        }),
        row({
          rowNumber: 9,
          selected: false,
          mapped: full.mapped,
        }),
      ],
      emptyManualResolutionDecisions(),
      []
    );
    assert.deepEqual(equivalent.pairs[0]!.recommendation, {
      decision: "keep_left",
      basis: "equivalent",
    });
    assert.equal(equivalent.admitPayload, false);

    const emailConflict = assessManualResolution(
      emailConflictPair(219, 254),
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(emailConflict.pairs[0]!.recommendation, null);
    assert.equal(emailConflict.confirmBlocked, true);

    const parentOrder = assessManualResolution(
      parentOrderPair(136, 360),
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(parentOrder.pairs[0]!.recommendation, null);

    const oibConflict = assessManualResolution(
      oibConflictPair(25, 54),
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(oibConflict.pairs[0]!.recommendation, null);
    assert.equal(oibConflict.counts.needsManualReview, 2);
  });

  it("masks OIB, phone, and email", () => {
    const oib = maskOib(SYNTHETIC_OIB);
    const phone = maskPhone("091 555 1234");
    const email = maskEmail("jana.longname@example.test");
    assert.equal(oib.includes(SYNTHETIC_OIB), false);
    assert.equal(phone.includes("5551234") || phone.includes("0915551234"), false);
    assert.equal(email.includes("jana.longname"), false);
    assert.equal(email.includes("example"), false);
    assert.match(email, /@/);
  });

  it("does not admit any row from an unresolved duplicate cluster", () => {
    const shared = mapped({
      first_name: "Ema",
      last_name: "Juric",
      date_of_birth: "2014-04-04",
    });
    const rows = [2, 3, 4].map((rowNumber) =>
      row({
        rowNumber,
        selected: false,
        mapped: { ...shared, external_code: `C-${rowNumber}` },
      })
    );
    const open = assessManualResolution(rows, emptyManualResolutionDecisions(), []);
    assert.equal(open.clusters.length, 1);
    assert.equal(open.clusters[0]!.importableRowNumber, null);
    assert.equal(open.admitPayload, false);
    const forcedKeep = assessManualResolution(
      rows,
      decisions({ clusters: { [open.clusters[0]!.id]: "keep_importable" } }),
      []
    );
    assert.equal(forcedKeep.rejected, true);
    assert.equal(forcedKeep.admitPayload, false);
    const closed = assessManualResolution(
      rows,
      decisions({ clusters: { [open.clusters[0]!.id]: "exclude_all" } }),
      []
    );
    assert.equal(closed.admitPayload, true);
    assert.deepEqual(closed.admittedRowNumbers, []);
    assert.equal(closed.counts.excludedDuplicateRows, 3);
  });

  it("keeps a keeper email when only the excluded twin shares it", () => {
    const prepared = prepareResolvedMemberPayload({
      rows: [...parentOrderPair(136, 360), newAna(2)],
      decisions: decisions({ pairs: { "136-360": "keep_left" } }),
    });
    const keeper = prepared.rows.find((item) => item.rowNumber === 136);
    assert.equal(keeper?.emailDisposition?.disposition, "member_email");
    assert.equal(keeper?.emailDisposition?.sharedBatchCount, 1);

    const persisted = persistImportMembersBatch({
      clubId: "00000000-0000-4000-8000-0000000000aa",
      mode: "dry_run",
      rows: prepared.rows,
    });
    const outcome = persisted.outcomes.find((item) => item.rowNumber === 136);
    assert.equal(outcome?.payload?.email, "luka@example.test");
    assert.equal(outcome?.payload?.family_contact_email, null);

    const siblings = prepareResolvedMemberPayload({
      rows: [
        row({
          rowNumber: 4,
          mapped: mapped({
            first_name: "Ana",
            last_name: "Horvat",
            email: "family@example.test",
          }),
        }),
        row({
          rowNumber: 5,
          mapped: mapped({
            first_name: "Iva",
            last_name: "Horvat",
            email: "family@example.test",
          }),
        }),
      ],
      decisions: emptyManualResolutionDecisions(),
    });
    assert.equal(siblings.rows[0]?.emailDisposition?.disposition, "family_contact");
    assert.equal(siblings.rows[1]?.emailDisposition?.disposition, "family_contact");
  });

  it("keeps a shared family email when the other person is not admitted", () => {
    const member = row({
      rowNumber: 2,
      mapped: mapped({
        first_name: "Luka",
        last_name: "Maric",
        date_of_birth: "2011-11-11",
        email: "family@example.test",
      }),
    });
    const coach = row({
      rowNumber: 3,
      selected: false,
      mapped: mapped({
        first_name: "Ana",
        last_name: "Horvat",
        email: "family@example.test",
      }),
    });
    const excluded = prepareResolvedMemberPayload({
      rows: [member, coach],
      decisions: decisions({
        rows: { "3": status("exclude_non_member", "coach") },
      }),
    });
    assert.equal(
      excluded.rows.find((item) => item.rowNumber === 2)?.emailDisposition?.disposition,
      "family_contact"
    );
    const excludedPayload = persistImportMembersBatch({
      clubId: "00000000-0000-4000-8000-0000000000aa",
      mode: "dry_run",
      rows: excluded.rows,
    });
    assert.equal(excludedPayload.outcomes[0]?.payload?.email, null);
    assert.equal(
      excludedPayload.outcomes[0]?.payload?.family_contact_email,
      "family@example.test"
    );

    const unselected = prepareResolvedMemberPayload({
      rows: [member, { ...coach, selected: false }],
      decisions: emptyManualResolutionDecisions(),
    });
    assert.equal(
      unselected.rows.find((item) => item.rowNumber === 2)?.emailDisposition
        ?.disposition,
      "family_contact"
    );

    const invalidOther = row({
      rowNumber: 4,
      selected: false,
      mapped: mapped({
        first_name: null,
        last_name: "Horvat",
        email: "family@example.test",
      }),
    });
    const withInvalid = prepareResolvedMemberPayload({
      rows: [member, invalidOther],
      decisions: emptyManualResolutionDecisions(),
    });
    assert.equal(
      withInvalid.rows.find((item) => item.rowNumber === 2)?.emailDisposition
        ?.disposition,
      "family_contact"
    );
  });

  it("shows a valid row whose only duplicate is invalid and blocks confirm", () => {
    const invalid = row({
      rowNumber: 4,
      selected: false,
      mapped: mapped({
        first_name: null,
        last_name: "Kovac",
        external_code: "MK-X",
      }),
    });
    const valid = row({
      rowNumber: 9,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        external_code: "MK-X",
        email: "mia.only@example.test",
      }),
    });
    const open = assessManualResolution(
      [invalid, valid, newAna(2)],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(open.pairs.length, 1);
    assert.equal(open.pairs[0]!.id, "4-9");
    assert.ok(open.pairs[0]!.matchLabels.includes("Same external code"));
    assert.equal(open.confirmBlocked, true);
    assert.equal(open.admitPayload, false);
    assert.equal(
      open.outcomes.find((item) => item.rowNumber === 9)?.outcome,
      "needs_manual_review"
    );

    const kept = prepareResolvedMemberPayload({
      rows: [invalid, valid, newAna(2)],
      decisions: decisions({ pairs: { "4-9": "keep_right" } }),
    });
    assert.equal(kept.assessment.admitPayload, true);
    assert.deepEqual(kept.assessment.admittedRowNumbers, [2, 9]);
    assert.equal(
      kept.rows.find((item) => item.rowNumber === 9)?.duplicateClass,
      "NEW"
    );

    const keepInvalid = assessManualResolution(
      [invalid, valid, newAna(2)],
      decisions({ pairs: { "4-9": "keep_left" } }),
      []
    );
    assert.equal(keepInvalid.confirmBlocked, true);
    assert.equal(keepInvalid.admitPayload, false);
    assert.deepEqual(keepInvalid.admittedRowNumbers, []);
  });

  it("does not fold an invalid peer into an already mutual duplicate pair", () => {
    const invalid = row({
      rowNumber: 12,
      selected: false,
      mapped: mapped({
        first_name: null,
        last_name: "Kovac",
        external_code: "MK-1",
      }),
    });
    const assessment = assessManualResolution(
      [...duplicatePair(10, 11), invalid],
      decisions({ pairs: { "10-11": "keep_left" } }),
      []
    );
    assert.equal(assessment.pairs.length, 1);
    assert.equal(assessment.pairs[0]!.id, "10-11");
    assert.equal(assessment.clusters.length, 0);
    assert.equal(assessment.admitPayload, true);
    assert.deepEqual(assessment.admittedRowNumbers, [10]);
    assert.equal(
      assessment.outcomes.find((item) => item.rowNumber === 12)?.outcome,
      "invalid"
    );
  });

  it("rejects non-canonical row decision keys instead of ignoring them", () => {
    const ana = newAna(1);
    const payloadFor = (key: string, decision: ReturnType<typeof status>) =>
      JSON.stringify({
        version: 1,
        rows: [
          {
            rowNumber: ana.rowNumber,
            mapped: ana.mapped,
            parentPlan: ana.parentPlan,
            selected: ana.selected,
          },
        ],
        decisions: { rows: { [key]: decision } },
      });

    const padded = parseManualResolutionEnvelope(
      payloadFor("01", status("exclude_non_member", "coach"))
    );
    if (padded.ok === false) assert.fail(padded.message);
    const paddedResolution = prepareResolvedMemberPayload({
      rows: padded.rows,
      decisions: padded.decisions,
    });
    assert.equal(paddedResolution.assessment.rejected, true);
    assert.equal(paddedResolution.rows.length, 0);

    const scientific = parseManualResolutionEnvelope(
      payloadFor("1e0", status("needs_manual_review"))
    );
    if (scientific.ok === false) assert.fail(scientific.message);
    const scientificResolution = prepareResolvedMemberPayload({
      rows: scientific.rows,
      decisions: scientific.decisions,
    });
    assert.equal(scientificResolution.assessment.rejected, true);
    assert.equal(scientificResolution.rows.length, 0);

    const canonical = prepareResolvedMemberPayload({
      rows: [ana],
      decisions: decisions({
        rows: { "1": status("exclude_non_member", "coach") },
      }),
    });
    assert.equal(canonical.assessment.rejected, false);
    assert.equal(canonical.assessment.admitPayload, true);
    assert.deepEqual(canonical.assessment.admittedRowNumbers, []);
    assert.equal(canonical.assessment.counts.excludedNonMemberRows, 1);
  });

  it("lets the owner keep a valid row that collides only with invalid peers", () => {
    const valid = row({
      rowNumber: 9,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        external_code: "A-1",
        email: "mia.only@example.test",
      }),
    });
    const invalidA = row({
      rowNumber: 4,
      selected: false,
      mapped: mapped({
        first_name: null,
        last_name: "Kovac",
        external_code: "A-1",
      }),
    });
    const invalidB = row({
      rowNumber: 5,
      selected: false,
      mapped: mapped({
        first_name: null,
        last_name: "Other",
        external_code: "A-1",
      }),
    });
    const open = assessManualResolution(
      [valid, invalidA, invalidB],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(open.pairs.length, 0);
    assert.equal(open.clusters.length, 1);
    assert.equal(open.clusters[0]!.importableRowNumber, 9);
    assert.equal(open.confirmBlocked, true);
    assert.equal(open.admitPayload, false);

    const kept = assessManualResolution(
      [valid, invalidA, invalidB, newAna(2)],
      decisions({ clusters: { [open.clusters[0]!.id]: "keep_importable" } }),
      []
    );
    assert.equal(kept.admitPayload, true);
    assert.deepEqual(kept.admittedRowNumbers, [2, 9]);
    assert.equal(kept.counts.includedResolvedDuplicateKeepers, 1);
    assert.equal(kept.counts.excludedDuplicateRows, 2);

    const validOib = row({
      rowNumber: 8,
      selected: false,
      mapped: mapped({
        first_name: "Teo",
        last_name: "Novak",
        date_of_birth: "2011-01-01",
        oib: SYNTHETIC_OIB,
        email: "teo.only@example.test",
      }),
    });
    const sharedInvalid = row({
      rowNumber: 3,
      selected: false,
      mapped: mapped({
        first_name: null,
        last_name: "X",
        external_code: "A-1",
        oib: SYNTHETIC_OIB,
      }),
    });
    const split = assessManualResolution(
      [valid, validOib, sharedInvalid],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(split.clusters.length, 0);
    assert.equal(split.pairs.length, 2);
    assert.equal(split.confirmBlocked, true);

    const both = assessManualResolution(
      [valid, validOib, sharedInvalid, newAna(2)],
      decisions({ pairs: { "3-8": "keep_right", "3-9": "keep_right" } }),
      []
    );
    assert.equal(both.admitPayload, true);
    assert.deepEqual(both.admittedRowNumbers, [2, 8, 9]);
    assert.equal(both.counts.excludedDuplicateRows, 1);
  });
});

function codeDifferPair(leftNumber: number, rightNumber: number): ImportRow[] {
  return [
    row({
      rowNumber: leftNumber,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        gender: "F",
        email: "mia@example.test",
        external_code: "11111",
        oib: SYNTHETIC_OIB,
        phone: "0911111111",
        address: "Ulica 1",
        parent_names_raw: "Kovac Iva",
      }),
    }),
    row({
      rowNumber: rightNumber,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        gender: "F",
        email: "mia@example.test",
        external_code: "22222",
      }),
    }),
  ];
}

function duplicatePair(leftNumber: number, rightNumber: number): ImportRow[] {
  return [
    row({
      rowNumber: leftNumber,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        external_code: "MK-1",
        phone: "0911111111",
        email: "mia.full@example.test",
        address: "Ulica 1",
        parent_names_raw: "Kovac Iva",
        gender: "F",
      }),
    }),
    row({
      rowNumber: rightNumber,
      selected: false,
      mapped: mapped({
        first_name: "Mia",
        last_name: "Kovac",
        date_of_birth: "2012-03-03",
        external_code: "MK-1",
        gender: "F",
      }),
    }),
  ];
}

function emailConflictPair(leftNumber: number, rightNumber: number): ImportRow[] {
  return [
    row({
      rowNumber: leftNumber,
      selected: false,
      mapped: mapped({
        first_name: "Sara",
        last_name: "Babic",
        date_of_birth: "2010-10-10",
        email: "sara.one@example.test",
      }),
    }),
    row({
      rowNumber: rightNumber,
      selected: false,
      mapped: mapped({
        first_name: "Sara",
        last_name: "Babic",
        date_of_birth: "2010-10-10",
        email: "sara.two@example.test",
      }),
    }),
  ];
}

function parentOrderPair(leftNumber: number, rightNumber: number): ImportRow[] {
  return [
    row({
      rowNumber: leftNumber,
      selected: false,
      mapped: mapped({
        first_name: "Luka",
        last_name: "Maric",
        date_of_birth: "2011-11-11",
        parent_names_raw: "Maric Ana",
        email: "luka@example.test",
      }),
    }),
    row({
      rowNumber: rightNumber,
      selected: false,
      mapped: mapped({
        first_name: "Luka",
        last_name: "Maric",
        date_of_birth: "2011-11-11",
        parent_names_raw: "Ana Maric",
        email: "luka@example.test",
      }),
    }),
  ];
}

function oibConflictPair(leftNumber: number, rightNumber: number): ImportRow[] {
  return [
    row({
      rowNumber: leftNumber,
      selected: false,
      mapped: mapped({
        first_name: "Petra",
        last_name: "Simic",
        date_of_birth: "2008-08-08",
        oib: SYNTHETIC_OIB,
        phone: "0911111111",
        address: "Ulica 1",
        parent_names_raw: "Simic Iva",
      }),
    }),
    row({
      rowNumber: rightNumber,
      selected: false,
      mapped: mapped({
        first_name: "Petra",
        last_name: "Simic",
        date_of_birth: "2008-08-08",
        oib: SYNTHETIC_OIB,
        phone: "0922222222",
        address: "Ulica 9",
        parent_names_raw: "Iva i Marko Simic",
      }),
    }),
  ];
}

function identityPair(
  leftNumber: number,
  rightNumber: number,
  leftExtra: Partial<MappedImportValues>,
  rightExtra: Partial<MappedImportValues>
): ImportRow[] {
  const base = {
    first_name: "Mia",
    last_name: "Kovac",
    date_of_birth: "2012-03-03",
    external_code: "MK-1",
    gender: "F",
  };
  return [
    row({
      rowNumber: leftNumber,
      selected: false,
      mapped: mapped({ ...base, ...leftExtra }),
    }),
    row({
      rowNumber: rightNumber,
      selected: false,
      mapped: mapped({ ...base, ...rightExtra }),
    }),
  ];
}

describe("auto-safe duplicate recommendations", () => {
  it("classifies equivalent, superset, blank, and material conflicts", () => {
    const [full, sparse] = duplicatePair(25, 54);
    assert.deepEqual(classifyDuplicatePairResolution(full.mapped, sparse.mapped), {
      confidence: "auto_safe",
      recommendation: { decision: "keep_left", basis: "more_complete" },
    });
    assert.deepEqual(classifyDuplicatePairResolution(sparse.mapped, full.mapped), {
      confidence: "auto_safe",
      recommendation: { decision: "keep_right", basis: "more_complete" },
    });
    assert.deepEqual(classifyDuplicatePairResolution(full.mapped, full.mapped), {
      confidence: "auto_safe",
      recommendation: { decision: "keep_left", basis: "equivalent" },
    });

    const blankLoses = identityPair(
      4,
      5,
      { email: null, phone: null },
      { email: "mia@example.test", phone: null }
    );
    assert.deepEqual(
      classifyDuplicatePairResolution(blankLoses[0]!.mapped, blankLoses[1]!.mapped),
      {
        confidence: "auto_safe",
        recommendation: { decision: "keep_right", basis: "more_complete" },
      }
    );

    const differentOib = identityPair(
      6,
      7,
      { oib: SYNTHETIC_OIB },
      { oib: OTHER_OIB }
    );
    assert.deepEqual(
      classifyDuplicatePairResolution(differentOib[0]!.mapped, differentOib[1]!.mapped),
      { confidence: "manual_required", recommendation: null }
    );

    const differentDob = identityPair(
      8,
      9,
      { oib: SYNTHETIC_OIB, date_of_birth: "2012-03-03" },
      { oib: SYNTHETIC_OIB, date_of_birth: "2013-03-03" }
    );
    assert.equal(
      classifyDuplicatePairResolution(differentDob[0]!.mapped, differentDob[1]!.mapped)
        .confidence,
      "manual_required"
    );

    const differentName = identityPair(
      12,
      13,
      { oib: SYNTHETIC_OIB, last_name: "Kovac" },
      { oib: SYNTHETIC_OIB, last_name: "Babic" }
    );
    assert.equal(
      classifyDuplicatePairResolution(
        differentName[0]!.mapped,
        differentName[1]!.mapped
      ).confidence,
      "manual_required"
    );

    const differentEmail = emailConflictPair(219, 254);
    assert.equal(
      classifyDuplicatePairResolution(
        differentEmail[0]!.mapped,
        differentEmail[1]!.mapped
      ).confidence,
      "manual_required"
    );
    assert.equal(recommendDuplicateKeeper(differentEmail[0]!.mapped, differentEmail[1]!.mapped), null);

    const parentText = parentOrderPair(136, 360);
    const parentResolution = classifyDuplicatePairResolution(
      parentText[0]!.mapped,
      parentText[1]!.mapped
    );
    assert.equal(parentResolution.confidence, "owner_review");
    assert.equal(parentResolution.recommendation, null);
    assert.equal(planParentImport(parentText[0]!.mapped.parent_names_raw).willCreateAuthUser, false);
    assert.notEqual(
      planParentImport(parentText[0]!.mapped.parent_names_raw).status,
      "create_candidate"
    );

    const phoneOnly = identityPair(
      14,
      15,
      { phone: "0911111111" },
      { phone: "0922222222" }
    );
    assert.equal(
      classifyDuplicatePairResolution(phoneOnly[0]!.mapped, phoneOnly[1]!.mapped)
        .confidence,
      "owner_review"
    );

    const complementary = identityPair(
      16,
      17,
      { phone: "0911111111", address: null },
      { phone: null, address: "Ulica 2" }
    );
    assert.equal(
      classifyDuplicatePairResolution(
        complementary[0]!.mapped,
        complementary[1]!.mapped
      ).confidence,
      "owner_review"
    );
  });

  it("applies only unresolved AUTO-SAFE pairs and keeps confirm blocked", () => {
    const rows = [
      newAna(2),
      ...duplicatePair(10, 11),
      ...emailConflictPair(20, 21),
      ...parentOrderPair(30, 31),
    ];
    const applied = applySafeDuplicateRecommendations(
      rows,
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(applied.pairs["10-11"], "keep_left");
    assert.equal(applied.pairs["20-21"], undefined);
    assert.equal(applied.pairs["30-31"], undefined);

    const alreadyExcluded = applySafeDuplicateRecommendations(
      duplicatePair(10, 11),
      decisions({ pairs: { "10-11": "exclude_both" } }),
      []
    );
    assert.equal(alreadyExcluded.pairs["10-11"], "exclude_both");

    const deferred = decisions({ pairs: { "10-11": "needs_manual_review" } });
    const deferredRows = duplicatePair(10, 11);
    const leftDeferred = applySafeDuplicateRecommendations(deferredRows, deferred, []);
    assert.equal(leftDeferred.pairs["10-11"], "needs_manual_review");
    const deferredAssessment = assessManualResolution(deferredRows, deferred, []);
    assert.equal(
      deferredAssessment.pairs.filter((pair) =>
        isApplicableAutoSafePair(pair, deferred)
      ).length,
      0
    );

    const blocked = assessManualResolution(rows, applied, []);
    assert.equal(blocked.confirmBlocked, true);
    assert.equal(blocked.admitPayload, false);
    assert.equal(blocked.pairs.find((pair) => pair.id === "10-11")?.confidence, "auto_safe");
    assert.equal(blocked.pairs.find((pair) => pair.id === "20-21")?.confidence, "manual_required");
    assert.equal(blocked.pairs.find((pair) => pair.id === "30-31")?.confidence, "owner_review");

    const closed = assessManualResolution(
      rows,
      decisions({
        pairs: {
          "10-11": "keep_left",
          "20-21": "keep_left",
          "30-31": "exclude_both",
        },
      }),
      []
    );
    assert.equal(closed.rejected, false);
    assert.equal(closed.admitPayload, true);
    assert.deepEqual(closed.admittedRowNumbers, [2, 10, 20]);
    assert.equal(closed.counts.includedNewCandidates, 1);
    assert.equal(closed.counts.includedResolvedDuplicateKeepers, 2);
    assert.equal(closed.counts.finalMemberCandidateCount, 3);
    assert.equal(closed.counts.excludedDuplicateRows, 4);
    assert.ok(!closed.admittedRowNumbers.includes(11));
    assert.ok(!closed.admittedRowNumbers.includes(21));
    assert.ok(!closed.admittedRowNumbers.includes(30));
    assert.ok(!closed.admittedRowNumbers.includes(31));
  });

  it("rejects a manipulated recommendation and never admits both sides", () => {
    const rows = duplicatePair(10, 11);
    const keepLeft = decisions({ pairs: { "10-11": "keep_left" } });
    const open = assessManualResolution(rows, emptyManualResolutionDecisions(), []);
    const claims = acceptedAutoSafeRecommendations(open.pairs, keepLeft);
    assert.deepEqual(claims["10-11"], {
      decision: "keep_left",
      basis: "more_complete",
      confidence: "auto_safe",
    });

    const accepted = assessManualResolution(rows, keepLeft, [], claims);
    assert.equal(accepted.rejected, false);
    assert.deepEqual(accepted.admittedRowNumbers, [10]);

    const mismatched = assessManualResolution(rows, keepLeft, [], {
      "10-11": {
        decision: "keep_right",
        basis: "more_complete",
        confidence: "auto_safe",
      },
    });
    assert.equal(mismatched.rejected, true);
    assert.equal(mismatched.admitPayload, false);
    assert.deepEqual(mismatched.admittedRowNumbers, []);

    const ownerOverride = assessManualResolution(
      rows,
      decisions({ pairs: { "10-11": "keep_right" } }),
      [],
      {}
    );
    assert.equal(ownerOverride.rejected, false);
    assert.deepEqual(ownerOverride.admittedRowNumbers, [11]);

    const [left, right] = rows;
    const bothClaimed = assessManualResolution(
      [left!, { ...right!, selected: true }],
      keepLeft,
      []
    );
    assert.equal(bothClaimed.rejected, true);
    assert.equal(bothClaimed.admitPayload, false);

    const parentRows = parentOrderPair(136, 360);
    const forged = parseManualResolutionEnvelope(
      JSON.stringify({
        version: 1,
        rows: parentRows,
        decisions: { pairs: { "136-360": "keep_left" }, clusters: {}, rows: {} },
        recommendations: {
          "136-360": {
            decision: "keep_left",
            basis: "equivalent",
            confidence: "auto_safe",
          },
        },
      })
    );
    assert.equal(forged.ok, true);
    if (forged.ok) {
      const rechecked = assessManualResolution(
        forged.rows,
        forged.decisions,
        [],
        forged.recommendations
      );
      assert.equal(rechecked.rejected, true);
      assert.equal(rechecked.admitPayload, false);
    }

    const badShape = parseManualResolutionEnvelope(
      JSON.stringify({
        version: 1,
        rows: parentRows,
        decisions: { pairs: {}, clusters: {}, rows: {} },
        recommendations: {
          "136-360": {
            decision: "keep_left",
            basis: "equivalent",
            confidence: "owner_review",
          },
        },
      })
    );
    assert.equal(badShape.ok, false);
  });

  it("keeps the losing row out of the dry-run payload and the would-create count", () => {
    const [full, sparse] = duplicatePair(10, 11);
    const previewRows = [
      newAna(2),
      {
        ...full!,
        duplicateClass: "POSSIBLE_DUPLICATE" as const,
        selected: false,
      },
      {
        ...sparse!,
        duplicateClass: "POSSIBLE_DUPLICATE" as const,
        selected: false,
      },
    ];
    const stalePreview = summarizePreview(previewRows);
    assert.equal(stalePreview.newCandidates, 1);
    assert.equal(stalePreview.wouldCreateMembers, 1);

    const prepared = prepareResolvedMemberPayload({
      rows: previewRows,
      decisions: decisions({ pairs: { "10-11": "keep_left" } }),
    });
    assert.equal(prepared.assessment.admitPayload, true);
    assert.equal(prepared.assessment.counts.includedNewCandidates, 1);
    assert.equal(prepared.assessment.counts.includedResolvedDuplicateKeepers, 1);
    assert.equal(prepared.assessment.counts.finalMemberCandidateCount, 2);
    assert.equal(prepared.rows.length, 2);
    assert.notEqual(
      stalePreview.wouldCreateMembers,
      prepared.assessment.counts.finalMemberCandidateCount
    );
    assert.deepEqual(
      prepared.rows.map((item) => item.rowNumber),
      [2, 10]
    );
    assert.equal(prepared.rows[0]!.parentPlan.willCreateAuthUser, false);
    assert.equal(prepared.rows[1]!.parentPlan.willCreateAuthUser, false);

    const recheck = prepareImportRowsForExecute(prepared.rows, [], {
      rosterComplete: true,
    });
    assert.deepEqual(recheck.preflight.eligibleRowNumbers, [2, 10]);
    assert.equal(recheck.preflight.blockedRows.length, 0);

    const result = executeMemberImport({
      clubId: "00000000-0000-4000-8000-0000000000aa",
      rows: recheck.rows,
      mode: "dry_run",
    });
    assert.equal(result.persisted, false);
    assert.equal(result.imported, 2);
    assert.deepEqual(
      result.rowResults.map((item) => item.rowNumber),
      [2, 10]
    );

    const persisted = persistImportMembersBatch({
      clubId: "00000000-0000-4000-8000-0000000000aa",
      mode: "dry_run",
      rows: prepared.rows,
    });
    assert.equal(persisted.persisted, false);
    assert.deepEqual(
      persisted.outcomes.map((item) => item.rowNumber),
      [2, 10]
    );
    assert.ok(persisted.outcomes.every((item) => item.status === "dry_run"));
    assert.ok(persisted.outcomes.every((item) => item.persisted === false));
  });

  it("does not infer staff and keeps non-member exclusions owner-only", () => {
    const coachNamed = row({
      rowNumber: 40,
      mapped: mapped({
        first_name: "Trener",
        last_name: "Kovac",
        date_of_birth: "1980-01-02",
        external_code: "STAFF-LOOKING",
      }),
    });
    const open = assessManualResolution(
      [coachNamed, newAna(2)],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(open.admitPayload, true);
    assert.deepEqual(open.admittedRowNumbers, [2, 40]);
    assert.equal(open.counts.excludedNonMemberRows, 0);
    assert.equal(
      open.outcomes.find((item) => item.rowNumber === 40)?.outcome,
      "included_new"
    );

    const excluded = assessManualResolution(
      [coachNamed, newAna(2)],
      decisions({ rows: { "40": status("exclude_non_member", "coach") } }),
      []
    );
    assert.equal(excluded.admitPayload, true);
    assert.deepEqual(excluded.admittedRowNumbers, [2]);
    assert.equal(excluded.counts.excludedNonMemberRows, 1);
    assert.equal(coachNamed.parentPlan.willCreateAuthUser, false);
  });

  it("admits a member-only sheet that has no parent column", () => {
    const headers = ["Šifra", "Prezime i ime", "Datum Rođenja", "OIB"];
    const mapping = suggestColumnMapping(headers);
    assert.equal(mapping.parent_names_raw, undefined);
    assert.equal(mapping.external_code, "Šifra");
    assert.equal(mapping.first_name, "Prezime i ime");

    const values = applyColumnMapping(
      {
        Šifra: "M-9",
        "Prezime i ime": "Kovac Mia",
        "Datum Rođenja": "2012-03-03",
        OIB: SYNTHETIC_OIB,
      },
      mapping
    );
    assert.equal(values.parent_names_raw, null);
    assert.equal(values.last_name, "Kovac");
    assert.equal(values.first_name, "Mia");
    assert.equal(
      validateMappedRow(values).issues.some((issue) => issue.severity === "error"),
      false
    );

    const memberOnly = row({ rowNumber: 2, selected: true, mapped: values });
    assert.equal(memberOnly.parentPlan.status, "none");
    assert.equal(memberOnly.parentPlan.willCreateAuthUser, false);
    assert.equal(isMemberImportRowEligible(memberOnly), true);

    const assessment = assessManualResolution(
      [memberOnly],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(assessment.pairs.length, 0);
    assert.equal(assessment.admitPayload, true);
    assert.deepEqual(assessment.admittedRowNumbers, [2]);
    assert.equal(assessment.counts.finalMemberCandidateCount, 1);
    const prepared = prepareResolvedMemberPayload({
      rows: [memberOnly],
      decisions: emptyManualResolutionDecisions(),
    });
    assert.equal(prepared.rows[0]!.parentPlan.willCreateAuthUser, false);
    assert.notEqual(prepared.rows[0]!.parentPlan.status, "create_candidate");
    assert.notEqual(prepared.rows[0]!.parentPlan.status, "link_existing");
  });

  describe("external code disagreements", () => {
    it("classifies same name, DOB, gender and email with different codes as owner review", () => {
      const [complete, sparse] = codeDifferPair(11, 163);
      const resolution = classifyDuplicatePairResolution(
        complete!.mapped,
        sparse!.mapped
      );
      assert.equal(resolution.confidence, "owner_review");
      assert.equal(resolution.recommendation, null);
      assert.equal(
        recommendDuplicateKeeper(complete!.mapped, sparse!.mapped),
        null
      );

      const assessed = assessManualResolution(
        [complete!, sparse!],
        emptyManualResolutionDecisions(),
        []
      );
      assert.equal(assessed.pairs[0]?.confidence, "owner_review");
      assert.equal(assessed.pairs[0]?.recommendation, null);
      const applied = applySafeDuplicateRecommendations(
        [complete!, sparse!],
        emptyManualResolutionDecisions(),
        []
      );
      assert.equal(applied.pairs["11-163"], undefined);
      assert.equal(
        isApplicableAutoSafePair(assessed.pairs[0]!, emptyManualResolutionDecisions()),
        false
      );

      const claimedSafe = assessManualResolution(
        [complete!, sparse!],
        decisions({ pairs: { "11-163": "keep_left" } }),
        [],
        {
          "11-163": {
            confidence: "auto_safe",
            decision: "keep_left",
            basis: "more_complete",
          },
        }
      );
      assert.equal(claimedSafe.rejected, true);
      assert.equal(claimedSafe.admitPayload, false);
    });

    it("keeps a same-code complete and sparse pair auto-safe", () => {
      const [full, sparse] = duplicatePair(25, 54);
      assert.deepEqual(classifyDuplicatePairResolution(full!.mapped, sparse!.mapped), {
        confidence: "auto_safe",
        recommendation: { decision: "keep_left", basis: "more_complete" },
      });
      const blankCode = codeDifferPair(4, 5);
      blankCode[1]!.mapped.external_code = null;
      assert.deepEqual(
        classifyDuplicatePairResolution(blankCode[0]!.mapped, blankCode[1]!.mapped),
        {
          confidence: "auto_safe",
          recommendation: { decision: "keep_left", basis: "more_complete" },
        }
      );
    });

    it("keeps OIB, name, DOB, gender and email conflicts manual required", () => {
      const [left, right] = codeDifferPair(6, 7);
      right!.mapped.oib = OTHER_OIB;
      assert.equal(
        classifyDuplicatePairResolution(left!.mapped, right!.mapped).confidence,
        "manual_required"
      );

      const email = codeDifferPair(8, 9);
      email[1]!.mapped.email = "other@example.test";
      assert.equal(
        classifyDuplicatePairResolution(email[0]!.mapped, email[1]!.mapped).confidence,
        "manual_required"
      );

      const name = codeDifferPair(12, 13);
      name[1]!.mapped.oib = SYNTHETIC_OIB;
      name[1]!.mapped.last_name = "Babic";
      assert.equal(
        classifyDuplicatePairResolution(name[0]!.mapped, name[1]!.mapped).confidence,
        "manual_required"
      );

      const dob = codeDifferPair(14, 15);
      dob[1]!.mapped.oib = SYNTHETIC_OIB;
      dob[1]!.mapped.date_of_birth = "2013-03-03";
      assert.equal(
        classifyDuplicatePairResolution(dob[0]!.mapped, dob[1]!.mapped).confidence,
        "manual_required"
      );

      const gender = codeDifferPair(16, 17);
      gender[1]!.mapped.gender = "M";
      assert.equal(
        classifyDuplicatePairResolution(gender[0]!.mapped, gender[1]!.mapped)
          .confidence,
        "manual_required"
      );
    });

    it("rejects a payload that selects both rows", () => {
      const both = codeDifferPair(11, 163).map((entry) => ({
        ...entry,
        selected: true,
      }));
      const assessment = assessManualResolution(
        both,
        decisions({ pairs: { "11-163": "keep_left" } }),
        []
      );
      assert.equal(assessment.rejected, true);
      assert.equal(assessment.admitPayload, false);
      assert.deepEqual(assessment.admittedRowNumbers, []);
    });

    it("blocks confirm while an owner-review pair is unresolved", () => {
      const assessment = assessManualResolution(
        [...codeDifferPair(11, 163), newAna(2)],
        emptyManualResolutionDecisions(),
        []
      );
      assert.equal(assessment.rejected, false);
      assert.equal(assessment.confirmBlocked, true);
      assert.equal(assessment.admitPayload, false);
      assert.deepEqual(assessment.admittedRowNumbers, []);
      assert.match(assessment.blockReasons.join(" "), /no explicit owner decision/);
    });

    it("admits only the owner-selected keeper and retains that external code", () => {
      const rows = codeDifferPair(11, 163);
      const assessment = assessManualResolution(
        rows,
        decisions({ pairs: { "11-163": "keep_left" } }),
        []
      );
      assert.equal(assessment.rejected, false);
      assert.equal(assessment.confirmBlocked, false);
      assert.equal(assessment.admitPayload, true);
      assert.deepEqual(assessment.admittedRowNumbers, [11]);
      assert.equal(
        assessment.admittedRowNumbers.includes(11) &&
          assessment.admittedRowNumbers.includes(163),
        false
      );

      const prepared = prepareResolvedMemberPayload({
        rows,
        decisions: decisions({ pairs: { "11-163": "keep_left" } }),
      });
      assert.equal(prepared.rows.length, 1);
      assert.equal(prepared.rows[0]!.rowNumber, 11);
      assert.equal(prepared.rows[0]!.mapped.external_code, "11111");
      assert.equal(prepared.rows[0]!.parentPlan.willCreateAuthUser, false);
      assert.equal(
        prepared.rows.some((item) => item.mapped.external_code === "22222"),
        false
      );
    });

    it("rejects a keeper whose external code belongs to an existing member", () => {
      const existing: ExistingMemberCandidate = {
        id: 70,
        first_name: "Someone",
        last_name: "Else",
        email: null,
        phone: null,
        date_of_birth: "2001-01-01",
        oib: null,
        external_code: "11111",
      };
      const colliding = assessManualResolution(
        codeDifferPair(11, 163),
        decisions({ pairs: { "11-163": "keep_left" } }),
        [existing]
      );
      assert.equal(colliding.rejected, true);
      assert.equal(colliding.admitPayload, false);
      assert.deepEqual(colliding.admittedRowNumbers, []);
      assert.match(colliding.publicMessage, /external code already belongs/i);
      assert.equal(
        prepareResolvedMemberPayload({
          rows: codeDifferPair(11, 163),
          decisions: decisions({ pairs: { "11-163": "keep_left" } }),
          existingMembers: [existing],
        }).rows.length,
        0
      );

      const otherKeeper = assessManualResolution(
        codeDifferPair(11, 163),
        decisions({ pairs: { "11-163": "keep_right" } }),
        [existing]
      );
      assert.equal(otherKeeper.rejected, false);
      assert.equal(otherKeeper.admitPayload, true);
      assert.deepEqual(otherKeeper.admittedRowNumbers, [163]);
    });
  });

  it("leaves both write gates closed and sends no invitations", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
    const types = readFileSync(
      "app/dashboard/members/import/_lib/types.ts",
      "utf8"
    );
    assert.match(types, /export const IMPORT_PRODUCTION_WRITES_ENABLED = false/);
    const sql = readFileSync(
      "docs/migrations/members-import-1-6-bulk-rpc-draft.sql",
      "utf8"
    );
    assert.match(sql, /writes_enabled boolean not null default false/);
    const source = readFileSync(
      "app/dashboard/members/import/_lib/manual-resolution.ts",
      "utf8"
    );
    assert.doesNotMatch(source, /inviteUserByEmail|sendInvite|nodemailer|resend/i);
    assert.doesNotMatch(source, /willCreateAuthUser:\s*true/);
  });
});

describe("owner review bulk proposals", () => {
  it("proposes the more complete row and does not apply it on load", () => {
    const rows = codeDifferPair(11, 163);
    const before = emptyManualResolutionDecisions();
    const assessed = assessManualResolution(rows, before, []);
    const proposal = assessed.pairs[0]?.ownerReviewProposal;
    assert.equal(assessed.pairs[0]?.confidence, "owner_review");
    assert.equal(assessed.pairs[0]?.recommendation, null);
    assert.equal(proposal?.decision, "keep_left");
    assert.equal(proposal?.keeperRowNumber, 11);
    assert.equal(proposal?.excludedRowNumber, 163);
    assert.equal(proposal?.leftExternalCode, "11111");
    assert.equal(proposal?.rightExternalCode, "22222");
    assert.equal(proposal?.externalCodesDiffer, true);
    assert.match(proposal?.differences.join(" ") ?? "", /11111/);
    assert.match(proposal?.differences.join(" ") ?? "", /22222/);
    assert.equal(before.pairs["11-163"], undefined);
    assert.equal(
      applySafeDuplicateRecommendations(rows, before, []).pairs["11-163"],
      undefined
    );

    const mirrored = [
      row({
        rowNumber: 11,
        selected: false,
        mapped: mapped({
          ...rows[1]!.mapped,
          external_code: "11111",
        }),
      }),
      row({
        rowNumber: 163,
        selected: false,
        mapped: mapped({
          ...rows[0]!.mapped,
          external_code: "22222",
        }),
      }),
    ];
    const rightProposal = assessManualResolution(
      mirrored,
      emptyManualResolutionDecisions(),
      []
    ).pairs[0]?.ownerReviewProposal;
    assert.equal(rightProposal?.decision, "keep_right");
    assert.equal(rightProposal?.keeperRowNumber, 163);
  });

  it("withholds a proposal when identity evidence or a populated value disagrees", () => {
    const strangers = assessManualResolution(
      [
        newAna(2),
        row({
          rowNumber: 3,
          selected: false,
          mapped: mapped({
            first_name: "Iva",
            last_name: "Horvat",
            date_of_birth: "2014-02-02",
            external_code: "99999",
          }),
        }),
      ],
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(strangers.pairs.length, 0);

    const equivalentCodes = codeDifferPair(4, 5).map((entry) =>
      row({
        rowNumber: entry.rowNumber,
        selected: false,
        mapped: mapped({
          first_name: "Mia",
          last_name: "Kovac",
          date_of_birth: "2012-03-03",
          gender: "F",
          email: "mia@example.test",
          external_code: entry.mapped.external_code,
        }),
      })
    );
    assert.equal(
      assessManualResolution(equivalentCodes, emptyManualResolutionDecisions(), [])
        .pairs[0]?.ownerReviewProposal,
      null
    );

    const oib = codeDifferPair(6, 7);
    oib[1]!.mapped.oib = OTHER_OIB;
    assert.equal(
      classifyDuplicatePairResolution(oib[0]!.mapped, oib[1]!.mapped).confidence,
      "manual_required"
    );

    const dob = codeDifferPair(8, 9);
    dob[1]!.mapped.oib = SYNTHETIC_OIB;
    dob[1]!.mapped.date_of_birth = "2013-03-03";
    assert.equal(
      classifyDuplicatePairResolution(dob[0]!.mapped, dob[1]!.mapped).confidence,
      "manual_required"
    );

    const name = codeDifferPair(12, 13);
    name[1]!.mapped.oib = SYNTHETIC_OIB;
    name[1]!.mapped.last_name = "Babic";
    assert.equal(
      classifyDuplicatePairResolution(name[0]!.mapped, name[1]!.mapped).confidence,
      "manual_required"
    );

    const email = codeDifferPair(14, 15);
    email[1]!.mapped.email = "other@example.test";
    assert.equal(
      classifyDuplicatePairResolution(email[0]!.mapped, email[1]!.mapped).confidence,
      "manual_required"
    );

    const gender = codeDifferPair(16, 17);
    gender[1]!.mapped.gender = "M";
    assert.equal(
      classifyDuplicatePairResolution(gender[0]!.mapped, gender[1]!.mapped).confidence,
      "manual_required"
    );

    const phone = codeDifferPair(18, 19);
    phone[1]!.mapped.phone = "0922222222";
    const phoneAssessment = assessManualResolution(
      phone,
      emptyManualResolutionDecisions(),
      []
    );
    assert.equal(phoneAssessment.pairs[0]?.confidence, "owner_review");
    assert.equal(phoneAssessment.pairs[0]?.ownerReviewProposal, null);
    assert.equal(phone[0]!.mapped.phone, "0911111111");
    assert.equal(phone[1]!.mapped.phone, "0922222222");

    const address = codeDifferPair(20, 21);
    address[1]!.mapped.address = "Ulica 9";
    assert.equal(
      assessManualResolution(address, emptyManualResolutionDecisions(), []).pairs[0]
        ?.ownerReviewProposal,
      null
    );

    const parent = codeDifferPair(22, 23);
    parent[1]!.mapped.parent_names_raw = "Other Parent";
    assert.equal(
      assessManualResolution(parent, emptyManualResolutionDecisions(), []).pairs[0]
        ?.ownerReviewProposal,
      null
    );
  });

  it("applies only the proposals the owner kept in the review list", () => {
    const first = codeDifferPair(11, 163);
    const second = codeDifferPair(30, 31);
    second[0]!.mapped.external_code = "33333";
    second[1]!.mapped.external_code = "44444";
    second[0]!.mapped.first_name = "Luka";
    second[1]!.mapped.first_name = "Luka";
    second[0]!.mapped.last_name = "Maric";
    second[1]!.mapped.last_name = "Maric";
    second[0]!.mapped.email = "luka@example.test";
    second[1]!.mapped.email = "luka@example.test";
    second[0]!.mapped.oib = null;
    const manual = emailConflictPair(20, 21);
    const rows = [...first, ...second, ...manual];
    const prior = emptyManualResolutionDecisions();
    const open = assessManualResolution(rows, prior, []);
    assert.equal(open.pairs.find((pair) => pair.id === "20-21")?.confidence, "manual_required");
    assert.equal(open.pairs.find((pair) => pair.id === "20-21")?.ownerReviewProposal, null);

    const partial = applyOwnerReviewProposals(rows, prior, [], ["11-163"]);
    assert.equal(partial.pairs["11-163"], "keep_left");
    assert.equal(partial.pairs["30-31"], undefined);
    assert.equal(partial.pairs["20-21"], undefined);
    assert.equal(prior.pairs["11-163"], undefined);

    const already = decisions({ pairs: { "30-31": "exclude_both" } });
    const kept = applyOwnerReviewProposals(rows, already, [], ["11-163", "30-31"]);
    assert.equal(kept.pairs["30-31"], "exclude_both");
    assert.equal(kept.pairs["11-163"], "keep_left");

    const blocked = assessManualResolution(rows, partial, []);
    assert.equal(blocked.confirmBlocked, true);
    assert.equal(blocked.admitPayload, false);

    const both = rows.map((entry) =>
      entry.rowNumber === 11 || entry.rowNumber === 163
        ? { ...entry, selected: true }
        : entry
    );
    const rejected = assessManualResolution(both, partial, []);
    assert.equal(rejected.rejected, true);
    assert.deepEqual(rejected.admittedRowNumbers, []);
  });

  it("rejects a stale or manipulated owner-review claim and an external-code collision", () => {
    const rows = codeDifferPair(11, 163);
    const decided = decisions({ pairs: { "11-163": "keep_left" } });
    const fresh = assessManualResolution(rows, decided, []);
    const claims = acceptedOwnerReviewRecommendations(fresh.pairs, decided);
    assert.equal(claims["11-163"]?.confidence, "owner_review");
    const admitted = assessManualResolution(rows, decided, [], claims);
    assert.equal(admitted.rejected, false);
    assert.deepEqual(admitted.admittedRowNumbers, [11]);
    const prepared = prepareResolvedMemberPayload({
      rows,
      decisions: decided,
      recommendations: claims,
    });
    assert.equal(prepared.rows.length, 1);
    assert.equal(prepared.rows[0]?.mapped.external_code, "11111");
    assert.equal(
      prepared.rows.some((item) => item.mapped.external_code === "22222"),
      false
    );
    assert.equal(prepared.rows[0]?.parentPlan.willCreateAuthUser, false);
    assert.equal(prepared.rows[0]?.emailDisposition?.disposition, "member_email");

    const otherPerson = newAna(2);
    otherPerson.mapped.email = "mia@example.test";
    const shared = prepareResolvedMemberPayload({
      rows: [...rows, otherPerson],
      decisions: decided,
      recommendations: claims,
    });
    assert.equal(
      shared.rows.find((item) => item.rowNumber === 11)?.emailDisposition?.disposition,
      "family_contact"
    );

    const changed = codeDifferPair(11, 163);
    changed[1]!.mapped.email = "other@example.test";
    const staleInput = assessManualResolution(changed, decided, [], claims);
    assert.equal(staleInput.rejected, true);
    assert.equal(staleInput.admitPayload, false);

    const existing: ExistingMemberCandidate = {
      id: 80,
      first_name: "Someone",
      last_name: "Else",
      email: null,
      phone: null,
      date_of_birth: "2001-01-01",
      oib: null,
      external_code: "22222",
    };
    const collided = assessManualResolution(rows, decided, [existing], claims);
    assert.equal(collided.rejected, true);
    assert.equal(
      assessManualResolution(rows, emptyManualResolutionDecisions(), [existing]).pairs[0]
        ?.ownerReviewProposal,
      null
    );
    const remembered = claimsForAcceptedOwnerReview(
      { "11-163": "keep_left" },
      decided
    );
    assert.equal(remembered["11-163"]?.confidence, "owner_review");
    const rememberedRejection = assessManualResolution(
      rows,
      decided,
      [existing],
      remembered
    );
    assert.equal(rememberedRejection.rejected, true);
    assert.equal(rememberedRejection.admitPayload, false);
    assert.deepEqual(
      claimsForAcceptedOwnerReview(
        { "11-163": "keep_left" },
        decisions({ pairs: { "11-163": "exclude_both" } })
      ),
      {}
    );

    const flipped = assessManualResolution(rows, decided, [], {
      "11-163": {
        confidence: "owner_review",
        decision: "keep_right",
        basis: "more_complete",
      },
    });
    assert.equal(flipped.rejected, true);

    const pretendedSafe = assessManualResolution(rows, decided, [], {
      "11-163": {
        confidence: "auto_safe",
        decision: "keep_left",
        basis: "more_complete",
      },
    });
    assert.equal(pretendedSafe.rejected, true);
  });

  it("keeps staff labels owner-controlled and both write gates closed", () => {
    const rows = codeDifferPair(11, 163);
    const applied = applyOwnerReviewProposals(rows, emptyManualResolutionDecisions(), [], [
      "11-163",
    ]);
    assert.equal(Object.keys(applied.rows).length, 0);
    const prepared = prepareResolvedMemberPayload({
      rows,
      decisions: applied,
    });
    assert.equal(prepared.rows[0]?.parentPlan.willCreateAuthUser, false);
    assert.notEqual(prepared.rows[0]?.parentPlan.status, "create_candidate");
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
    const types = readFileSync(
      "app/dashboard/members/import/_lib/types.ts",
      "utf8"
    );
    assert.match(types, /export const IMPORT_PRODUCTION_WRITES_ENABLED = false/);
    const sql = readFileSync(
      "docs/migrations/members-import-1-6-bulk-rpc-draft.sql",
      "utf8"
    );
    assert.match(sql, /writes_enabled boolean not null default false/);
    const ui = readFileSync(
      "app/dashboard/members/import/_components/ImportManualResolutionStep.tsx",
      "utf8"
    );
    assert.match(ui, /Review proposed keeper decisions/);
    assert.match(ui, /Accept reviewed recommendations/);
    assert.doesNotMatch(ui, /useEffect\(/);
    assert.equal(
      assessManualResolution(duplicatePair(25, 54), emptyManualResolutionDecisions(), [])
        .pairs[0]?.ownerReviewProposal,
      null
    );
    assert.equal(
      assessManualResolution(duplicatePair(25, 54), emptyManualResolutionDecisions(), [])
        .pairs[0]?.confidence,
      "auto_safe"
    );
  });

  it("undo removes only the bulk decisions that are still unchanged", () => {
    const applied = { "11-163": "keep_left" as const, "30-31": "keep_right" as const };
    const later = decisions({
      pairs: {
        "11-163": "keep_left",
        "30-31": "exclude_both",
        "40-41": "keep_left",
      },
      rows: { "2": { status: "exclude_non_member", note: "coach" } },
    });
    const reverted = revertBulkPairDecisions(later, applied);
    assert.equal(reverted.pairs["11-163"], undefined);
    assert.equal(reverted.pairs["30-31"], "exclude_both");
    assert.equal(reverted.pairs["40-41"], "keep_left");
    assert.equal(reverted.rows["2"]?.status, "exclude_non_member");
    assert.deepEqual(
      claimsAfterBulkUndo(
        { "11-163": "keep_left", "30-31": "keep_right", "8-9": "keep_left" },
        applied
      ),
      { "8-9": "keep_left" }
    );
  });

  it("releases a bulk pair after the owner edits it and clears a leftover inclusion", () => {
    const rows = [...codeDifferPair(11, 163), newAna(2, true)];
    const applied = { "11-163": "keep_left" as const };
    const accepted = decisions({
      pairs: applied,
      rows: {
        "11": { status: "include_as_member", note: null },
        "2": { status: "exclude_non_member", note: "staff" },
      },
    });
    const stuck = {
      ...accepted,
      pairs: {},
    };
    assert.equal(assessManualResolution(rows, stuck, []).rejected, true);

    const undone = revertBulkPairDecisions(accepted, applied);
    const assessed = assessManualResolution(rows, undone, []);
    assert.equal(undone.pairs["11-163"], undefined);
    assert.equal(undone.rows["11"], undefined);
    assert.equal(undone.rows["2"]?.note, "staff");
    assert.equal(assessed.rejected, false);
    assert.equal(assessed.confirmBlocked, true);

    const edited = retainUneditedBulkUndo(
      applied,
      decisions({ pairs: { "11-163": "exclude_both" } })
    );
    assert.equal(edited, null);
    const chosenAgain = decisions({
      pairs: { "11-163": "keep_left" },
      rows: { "11": { status: "include_as_member", note: null } },
    });
    const kept = revertBulkPairDecisions(
      chosenAgain,
      retainUneditedBulkUndo(edited, chosenAgain) ?? {}
    );
    assert.equal(kept.pairs["11-163"], "keep_left");
    assert.equal(kept.rows["11"]?.status, "include_as_member");
  });
});
