import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";

import {
  allowsClubManagerAccess,
  isClubManagerProfile,
} from "@/app/dashboard/_lib/authz-shared";
import {
  buildApprovedCompensationReport,
  buildCompensationHistoryReport,
  buildCompensationPreviewReport,
  buildWorkHoursReport,
  currentApprovedTotals,
  exactMajorDecimal,
  parseCoachReportFilters,
  safeExcelMoney,
  sanitizeReportText,
  type ApprovedCompensationSource,
} from "@/app/dashboard/coaches/_lib/coach-reports";
import { buildCoachReportPdf } from "@/app/dashboard/coaches/_lib/coach-reports-pdf";
import { buildCoachReportWorkbook } from "@/app/dashboard/coaches/_lib/coach-reports-excel";
import {
  calculateCoachCompensationPreview,
  calculateMonthlyCompensationPreview,
  type CompensationPreviewAgreement,
  type CompensationPreviewCoach,
  type CompensationPreviewSession,
  type CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import type { MonthlyWorkSourceRecord } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";

const CLUB = "club-1";
const COACH_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COACH_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`PASS ${label}`));
}

function workRecord(
  partial: Partial<MonthlyWorkSourceRecord> & Pick<MonthlyWorkSourceRecord, "id" | "coachId" | "status" | "durationMinutes">
): MonthlyWorkSourceRecord {
  return {
    clubId: CLUB,
    coachName: partial.coachId === COACH_B ? "Boris Babić" : "Ana Anić",
    trainingSessionId: partial.trainingSessionId ?? `session-${partial.id}`,
    sessionLabel: partial.sessionLabel ?? "2026-12-02 18:00–19:00",
    groupName: partial.groupName ?? "SENIORKE A",
    sessionDate: partial.sessionDate ?? "2026-12-02",
    workDate: partial.workDate ?? "2026-12-02",
    startedAt: partial.startedAt ?? "2026-12-02T17:00:00.000Z",
    endedAt: partial.endedAt ?? "2026-12-02T18:00:00.000Z",
    approvedAt: partial.status === "approved" ? "2026-12-03T10:00:00.000Z" : null,
    rejectedAt: partial.status === "rejected" ? "2026-12-03T10:00:00.000Z" : null,
    rejectionReason: partial.rejectionReason ?? null,
    ...partial,
  };
}

function compensationRecord(
  partial: Partial<ApprovedCompensationSource> &
    Pick<ApprovedCompensationSource, "id" | "status" | "version" | "totalMinor">
): ApprovedCompensationSource {
  return {
    clubId: CLUB,
    coachId: COACH_A,
    coachName: "Ana Anić",
    year: 2026,
    month: 12,
    currency: "EUR",
    model: "hourly",
    fingerprint: `fp-${partial.id}`,
    fixedMinor: null,
    hourlyMinor: partial.totalMinor,
    perTrainingMinor: null,
    snapshotTotalMinor: partial.totalMinor,
    approvedAt: partial.status === "approved" || partial.status === "superseded" ? "2026-12-04T10:00:00.000Z" : null,
    approvedByName: partial.status === "approved" || partial.status === "superseded" ? "Club Owner" : null,
    rejectedAt: partial.status === "rejected" ? "2026-12-04T11:00:00.000Z" : null,
    rejectedByName: partial.status === "rejected" ? "Club Admin" : null,
    rejectionReason: partial.status === "rejected" ? "Incomplete evidence" : null,
    correctionReason: null,
    supersedesRecordId: null,
    supersededByRecordId: null,
    createdAt: "2026-12-04T09:00:00.000Z",
    ...partial,
  };
}

async function main() {
  await pass("filters reject invalid coaches and require a coach for individual reports", () => {
    const current = { year: 2026, month: 12 };
    assert.equal(
      "error" in parseCoachReportFilters({ report: "individual-work-hours" }, current),
      true
    );
    assert.equal(
      "error" in
        parseCoachReportFilters(
          { report: "monthly-work-hours", coach: "not-a-uuid" },
          current
        ),
      true
    );
    const parsed = parseCoachReportFilters(
      { report: "monthly-work-hours", year: "2026", month: "12", status: "approved" },
      current
    );
    assert.equal("error" in parsed, false);
  });

  await pass("work-hour report keeps statuses separate and excludes the rejected verification record from approved hours", () => {
    const document = buildWorkHoursReport({
      kind: "monthly-work-hours",
      clubId: CLUB,
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      coachName: null,
      coachFilePart: null,
      filters: { year: 2026, month: 12, coachId: null, status: "all", page: 1 },
      records: [
        workRecord({ id: "1", coachId: COACH_A, status: "approved", durationMinutes: 60 }),
        workRecord({ id: "2", coachId: COACH_A, status: "submitted", durationMinutes: 30 }),
        workRecord({
          id: "3",
          coachId: COACH_A,
          status: "rejected",
          durationMinutes: 4,
          rejectionReason: "TEST RECORD – C4a production verification",
        }),
        workRecord({
          id: "4",
          coachId: COACH_B,
          status: "approved",
          durationMinutes: 45,
          sessionDate: "2026-12-31",
          workDate: "2027-01-01",
        }),
        workRecord({
          id: "5",
          coachId: COACH_A,
          status: "approved",
          durationMinutes: 90,
          sessionDate: "2026-11-30",
          workDate: "2026-12-01",
        }),
        workRecord({ id: "1", coachId: COACH_A, status: "approved", durationMinutes: 60 }),
      ],
    });
    const summary = document.tables[0].rows;
    const ana = summary.find((row) => row.coach.text === "Ana Anić");
    assert.equal(ana?.approved.number, 60);
    assert.equal(ana?.approved.text, "1 h");
    assert.equal(ana?.submitted.number, 30);
    assert.equal(ana?.rejected.number, 4);
    assert.equal(ana?.recorded.number, 94);
    assert.equal(ana?.recorded.text, "1 h 34 min");
    assert.equal(document.tables[1].rows.length, 4);
    assert.equal(document.tables[1].rows[0].start.text, "18:00");
    assert.match(document.summary[0].value, /1 h 45 min|105/);
    assert.equal(document.filenameStem, "ABASA_Work_Hours_2026-12");
  });

  await pass("corrected duration is counted once from the stored minutes", () => {
    const document = buildWorkHoursReport({
      kind: "individual-work-hours",
      clubId: CLUB,
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      coachName: "Ana Anić",
      coachFilePart: "Ana_Anic_aaaaaaaa",
      filters: { year: 2026, month: 12, coachId: COACH_A, status: "all", page: 1 },
      records: [
        workRecord({ id: "corrected", coachId: COACH_A, status: "approved", durationMinutes: 50 }),
        workRecord({ id: "corrected", coachId: COACH_A, status: "approved", durationMinutes: 40 }),
      ],
    });
    assert.equal(document.tables[0].rows[0].approved.number, 50);
    assert.equal(document.tables[1].rows.length, 1);
    assert.equal(document.summary[0].value, "Ana Anić");
  });

  await pass("individual report and empty month stay explicit", () => {
    const empty = buildWorkHoursReport({
      kind: "individual-work-hours",
      clubId: CLUB,
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      coachName: "Ana Anić",
      coachFilePart: "Ana_Anic_aaaaaaaa",
      filters: { year: 2026, month: 12, coachId: COACH_A, status: "all", page: 1 },
      records: [],
    });
    assert.equal(empty.emptyMessage, "No records match the selected filters.");
    assert.match(empty.filenameStem, /^ABASA_Coach_Work_Hours_2026-12_/);
  });

  await pass("large work-hour export includes every record beyond one page", () => {
    const records = Array.from({ length: 1001 }, (_, index) =>
      workRecord({
        id: `rec-${String(index).padStart(4, "0")}`,
        coachId: index % 2 === 0 ? COACH_A : COACH_B,
        status: "approved",
        durationMinutes: 10,
        trainingSessionId: `session-${index}`,
        sessionDate: "2026-12-10",
      })
    );
    const document = buildWorkHoursReport({
      kind: "monthly-work-hours",
      clubId: CLUB,
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      coachName: null,
      coachFilePart: null,
      filters: { year: 2026, month: 12, coachId: null, status: "all", page: 1 },
      records,
    });
    assert.equal(document.tables[1].rows.length, 1001);
    assert.equal(document.tables[0].rows.length, 2);
  });

  await pass("compensation preview uses the C5b engine and stays unapproved", () => {
    const coach: CompensationPreviewCoach = {
      id: COACH_A,
      clubId: CLUB,
      name: "Ana Anić",
    };
    const agreement: CompensationPreviewAgreement = {
      id: "agr-1",
      clubId: CLUB,
      coachId: COACH_A,
      model: "hourly",
      currency: "EUR",
      monthlyAmountMinor: null,
      hourlyRateMinor: 2000,
      perTrainingRateMinor: null,
      effectiveStart: "2026-01-01",
      effectiveEnd: null,
      voidedAt: null,
    };
    const session: CompensationPreviewSession = {
      id: "session-1",
      clubId: CLUB,
      sessionDate: "2026-12-02",
      status: "scheduled",
      cancelledAt: null,
      label: "2026-12-02 18:00–19:00",
    };
    const record: CompensationPreviewWorkRecord = {
      id: "work-1",
      clubId: CLUB,
      coachId: COACH_A,
      trainingSessionId: "session-1",
      workType: "TRAINING",
      sessionDate: "2026-12-02",
      workDate: "2026-12-02",
      durationMinutes: 60,
      status: "approved",
      sessionLabel: session.label,
    };
    const preview = calculateCoachCompensationPreview({
      clubId: CLUB,
      year: 2026,
      month: 12,
      coach,
      agreements: [agreement],
      records: [record],
      sessions: [session],
    });
    const overview = calculateMonthlyCompensationPreview({
      clubId: CLUB,
      coaches: [coach],
      agreements: [agreement],
      records: [record],
      sessions: [session],
      filters: { year: 2026, month: 12, coachId: null, status: "all", page: 1 },
    });
    const document = buildCompensationPreviewReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      previews: [preview],
      summary: overview.summary,
    });
    assert.equal(document.banner, "PREVIEW – NOT APPROVED");
    assert.equal(document.tables[0].rows[0].total.moneyMinor, String(preview.totalMinor));
    assert.doesNotMatch(JSON.stringify(document), /paid|invoice|payroll/i);

    const missing = calculateCoachCompensationPreview({
      clubId: CLUB,
      year: 2026,
      month: 12,
      coach,
      agreements: [],
      records: [record],
      sessions: [session],
    });
    const missingDoc = buildCompensationPreviewReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      previews: [missing],
      summary: {
        coachCount: 1,
        calculatedCount: 0,
        reviewCount: 1,
        totalsByCurrency: [],
        approvedMinutes: 0,
        eligibleSessionCount: 0,
      },
    });
    assert.equal(missing.totalMinor, null);
    assert.match(missingDoc.summary[0].value, /incomplete/i);
    assert.equal(missingDoc.tables[0].rows[0].total.text, "—");
  });

  await pass("approved compensation uses snapshots and does not add superseded amounts to current totals", () => {
    const original = compensationRecord({
      id: "rec-1",
      status: "superseded",
      version: 1,
      totalMinor: "1500",
      supersededByRecordId: "rec-2",
    });
    const replacement = compensationRecord({
      id: "rec-2",
      status: "approved",
      version: 2,
      totalMinor: "1800",
      supersedesRecordId: "rec-1",
      correctionReason: "Corrected duration",
    });
    const draft = compensationRecord({
      id: "rec-3",
      status: "draft",
      version: 1,
      totalMinor: "900",
      coachId: COACH_B,
      coachName: "Boris Babić",
    });
    const rejected = compensationRecord({
      id: "rec-4",
      status: "rejected",
      version: 1,
      totalMinor: "700",
      coachId: COACH_B,
      coachName: "Boris Babić",
    });
    const totals = currentApprovedTotals([original, replacement, draft, rejected]);
    assert.deepEqual(totals, [{ currency: "EUR", totalMinor: "1800" }]);
    const document = buildApprovedCompensationReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      records: [original, replacement, draft, rejected],
    });
    assert.equal(document.tables[1].rows.length, 1);
    assert.equal(document.tables[1].rows[0].total.moneyMinor, "1800");
    assert.equal(document.tables[2].rows.length, 3);
    assert.match(document.tables[2].rows[0].replacement.text, /v2/);
    const supersededOnly = buildApprovedCompensationReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      records: [original, replacement, draft, rejected],
      statusFilter: "superseded",
    });
    assert.equal(supersededOnly.tables[1].rows.length, 0);
    assert.equal(supersededOnly.tables[2].rows.length, 1);
    assert.match(supersededOnly.tables[2].rows[0].replacement.text, /v2/);
    assert.match(supersededOnly.summary[0].value, /18/);
  });

  await pass("history preserves superseded amounts and is not a payable total", () => {
    const document = buildCompensationHistoryReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      records: [
        compensationRecord({
          id: "rec-1",
          status: "superseded",
          version: 1,
          totalMinor: "1500",
          supersededByRecordId: "rec-2",
          correctionReason: "Corrected duration",
        }),
        compensationRecord({
          id: "rec-2",
          status: "approved",
          version: 2,
          totalMinor: "1800",
        }),
      ],
      audit: [
        {
          id: "audit-1",
          recordId: "rec-2",
          coachName: "Ana Anić",
          action: "replacement_approved",
          previousStatus: "draft",
          newStatus: "approved",
          reason: "Corrected duration",
          actorName: "Club Owner",
          createdAt: "2026-12-05T10:00:00.000Z",
        },
      ],
    });
    assert.equal(document.tables[0].rows[0].original.moneyMinor, "1500");
    assert.equal(document.tables[0].rows[0].replacement.moneyMinor, "1800");
    assert.match(document.notes[0], /not a payable/i);
  });

  await pass("excel workbook uses numeric cells, frozen headers, and formula protection", async () => {
    assert.equal(sanitizeReportText("=CMD()"), "'=CMD()");
    assert.equal(safeExcelMoney("1800"), 1800);
    assert.equal(safeExcelMoney("9007199254740993"), "9007199254740993");
    assert.equal(exactMajorDecimal("1800", "EUR"), "18.00");
    assert.equal(exactMajorDecimal("9007199254740993", "EUR"), "90071992547409.93");
    const document = buildApprovedCompensationReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      records: [
        compensationRecord({
          id: "rec-2",
          status: "approved",
          version: 2,
          totalMinor: "1800",
          coachName: "=Ana",
        }),
      ],
    });
    const bytes = await buildCoachReportWorkbook(document);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(bytes) as never);
    const sheet = workbook.getWorksheet("Approved Records");
    assert.ok(sheet);
    assert.equal(sheet?.getRow(1).font?.bold, true);
    assert.equal(sheet?.views?.[0]?.state, "frozen");
    assert.ok(sheet?.autoFilter);
    assert.equal(sheet?.getRow(2).getCell(1).value, "'=Ana");
    assert.equal(String(sheet?.getRow(1).getCell(8).value), "Approved total (minor units)");
    assert.equal(sheet?.getRow(2).getCell(8).value, 1800);
    assert.equal(typeof sheet?.getRow(2).getCell(8).value, "number");
  });

  await pass("pdf export is a real PDF with Croatian text, preview label, and multiple pages", async () => {
    const records = Array.from({ length: 80 }, (_, index) =>
      workRecord({
        id: `pdf-${index}`,
        coachId: COACH_A,
        coachName: "Čćž Šđ Ana Anić",
        status: index === 0 ? "rejected" : "approved",
        durationMinutes: index === 0 ? 4 : 30,
        rejectionReason: index === 0 ? "TEST RECORD – C4a production verification" : null,
      })
    );
    const document = buildWorkHoursReport({
      kind: "individual-work-hours",
      clubId: CLUB,
      clubName: "Košarkaški klub Šibenik",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      coachName: "Čćž Šđ Ana Anić",
      coachFilePart: "Ana",
      filters: { year: 2026, month: 12, coachId: COACH_A, status: "all", page: 1 },
      records,
    });
    const bytes = await buildCoachReportPdf(document, "hr");
    assert.equal(Buffer.from(bytes).subarray(0, 4).toString(), "%PDF");
    const loaded = await PDFDocument.load(bytes);
    assert.ok(loaded.getPageCount() >= 2);
    const dir = mkdtempSync(join(tmpdir(), "abasa-c6-"));
    const pdfPath = join(dir, "report.pdf");
    writeFileSync(pdfPath, bytes);
    const text = execFileSync("pdftotext", ["-layout", pdfPath, "-"], { encoding: "utf8" });
    assert.match(text, /Čćž Šđ Ana Anić/);
    assert.match(text, /Košarkaški klub Šibenik/);
    assert.match(text, /Radni sati trenera|Individual Work Hours|Izvještaj o radnim satima/);
    assert.match(text, /Stranica 2|Page 2/);

    const preview = buildCompensationPreviewReport({
      clubName: "ABASA",
      timeZone: "Europe/Zagreb",
      generatedAt: "2026-12-29T12:00:00.000Z",
      year: 2026,
      month: 12,
      previews: [],
      summary: {
        coachCount: 0,
        calculatedCount: 0,
        reviewCount: 0,
        totalsByCurrency: [],
        approvedMinutes: 0,
        eligibleSessionCount: 0,
      },
    });
    const previewPdf = await buildCoachReportPdf(preview);
    const previewPath = join(dir, "preview.pdf");
    writeFileSync(previewPath, previewPdf);
    const previewText = execFileSync("pdftotext", [previewPath, "-"], { encoding: "utf8" });
    assert.match(previewText, /PREVIEW – NOT APPROVED/);
    assert.match(previewText, /No records match the selected filters/);
  });

  await pass("manager authorization allows owners and administrators and denies other roles", () => {
    assert.equal(isClubManagerProfile({ role: "owner", is_owner: true }), true);
    assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
    assert.equal(
      allowsClubManagerAccess({ profile: { role: "owner", coach_access: true }, canManageClub: true }),
      true
    );
    assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
    assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
    assert.equal(allowsClubManagerAccess({ profile: null, canManageClub: false }), false);
    assert.equal(
      "error" in parseCoachReportFilters({ report: "monthly-work-hours", coach: "club-b" }, { year: 2026, month: 12 }),
      true
    );
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
