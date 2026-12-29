import assert from "node:assert/strict";

import {
  COACH_TERMINOLOGY_KEYS,
  normalizeCoachTerminology,
  resolveCoachTerminology,
} from "@/app/dashboard/coaches/_lib/coach-terminology";
import { coachAvailabilityMessages } from "@/app/dashboard/coaches/_lib/coach-availability-i18n";
import { coachCompensationMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-i18n";
import { coachLicenseMessages } from "@/app/dashboard/coaches/_lib/coach-licenses-i18n";
import { coachReportMessages } from "@/app/dashboard/coaches/_lib/coach-reports-i18n";
import { coachWorkHoursMonthlyMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly-i18n";
import { coachesExportMessages } from "@/app/dashboard/coaches/_lib/coaches-export-i18n";
import { buildWorkHoursReport } from "@/app/dashboard/coaches/_lib/coach-reports";
import { buildCoachReportPdf } from "@/app/dashboard/coaches/_lib/coach-reports-pdf";
import { buildCoachReportWorkbook } from "@/app/dashboard/coaches/_lib/coach-reports-excel";
import {
  allowsClubManagerAccess,
  isClubManagerProfile,
} from "@/app/dashboard/_lib/authz-shared";

function pass(label: string, fn: () => void | Promise<void>) {
  const result = fn();
  if (result && typeof (result as Promise<void>).then === "function") {
    throw new Error(`async pass used synchronously: ${label}`);
  }
  console.log(`PASS ${label}`);
}

pass("all six terminology presets resolve in English and Croatian", () => {
  const english = {
    coach: ["Coach", "Coaches"],
    leader: ["Leader", "Leaders"],
    instructor: ["Instructor", "Instructors"],
    mentor: ["Mentor", "Mentors"],
    teacher: ["Teacher", "Teachers"],
    trainer: ["Trainer", "Trainers"],
  } as const;
  const croatian = {
    coach: ["Trener", "Treneri", "trenera", "trenere"],
    leader: ["Voditelj", "Voditelji", "voditelja", "voditelje"],
    instructor: ["Instruktor", "Instruktori", "instruktora", "instruktore"],
    mentor: ["Mentor", "Mentori", "mentora", "mentore"],
    teacher: ["Učitelj", "Učitelji", "učitelja", "učitelje"],
    trainer: ["Trener", "Treneri", "trenera", "trenere"],
  } as const;

  for (const key of COACH_TERMINOLOGY_KEYS) {
    const en = resolveCoachTerminology(key, "en");
    const hr = resolveCoachTerminology(key, "hr");
    assert.equal(en.singular, english[key][0]);
    assert.equal(en.plural, english[key][1]);
    assert.equal(en.nav, english[key][1]);
    assert.equal(en.add, `Add ${english[key][0]}`);
    assert.equal(hr.singular, croatian[key][0]);
    assert.equal(hr.plural, croatian[key][1]);
    assert.equal(hr.genitiveSingular, croatian[key][2]);
    assert.equal(hr.accusativePlural, croatian[key][3]);
    assert.equal(hr.add, `Dodaj ${croatian[key][2]}`);
    assert.equal(hr.availabilityTitle, `Dostupnost ${croatian[key][2]}`);
    assert.equal(hr.emptyDirectory, `Nema ${croatian[key][2]} u ovom klubu.`);
  }
});

pass("invalid and missing terminology fall back to Coach", () => {
  assert.equal(normalizeCoachTerminology(null), "coach");
  assert.equal(normalizeCoachTerminology("Coach"), "coach");
  assert.equal(normalizeCoachTerminology("wizard"), "coach");
  assert.equal(resolveCoachTerminology("nope", "en").singular, "Coach");
  assert.equal(resolveCoachTerminology(undefined, "hr").plural, "Treneri");
});

pass("default catalogs stay Coach until a club selects another key", () => {
  assert.equal(coachAvailabilityMessages("en").title, "Coach Availability");
  assert.equal(coachAvailabilityMessages("hr").title, "Dostupnost trenera");
  assert.equal(coachCompensationMessages("en").title, "Coach Compensation");
  assert.equal(coachLicenseMessages("en").coach, "Coach");
  assert.equal(coachReportMessages("en").allCoaches, "All coaches");
  assert.equal(coachesExportMessages("en").reportTitle, "COACHES DIRECTORY");
  assert.equal(coachWorkHoursMonthlyMessages("en").coach, "Coach");
  assert.equal(resolveCoachTerminology("coach", "en").noMatch, "No matching coaches.");
  assert.equal(
    resolveCoachTerminology("coach", "en").emptyDirectory,
    "No coaches in this club."
  );
});

pass("selected terminology updates navigation, buttons, empty states, and reports", () => {
  const teacher = resolveCoachTerminology("teacher", "en");
  assert.equal(teacher.nav, "Teachers");
  assert.equal(teacher.add, "Add Teacher");
  assert.equal(teacher.profileTitle, "Teacher profile");
  assert.equal(teacher.availabilityTitle, "Teacher Availability");
  assert.equal(teacher.compensationTitle, "Teacher Compensation");
  assert.equal(teacher.original, "Original Teacher");
  assert.equal(teacher.licensesTitle, "Teacher Licenses");
  assert.equal(coachAvailabilityMessages("en", "teacher").title, "Teacher Availability");
  assert.equal(coachAvailabilityMessages("en", "teacher").empty, "No teachers match these filters.");
  assert.equal(coachCompensationMessages("hr", "teacher").title, "Naknade učitelja");
  assert.equal(coachLicenseMessages("en", "instructor").add, "Add Instructor License");
  assert.equal(coachReportMessages("en", "mentor").coach, "Mentor");
  assert.equal(coachReportMessages("hr", "mentor").chooseCoach, "Odaberite mentora za pojedinačni izvještaj radnih sati.");
  assert.equal(coachesExportMessages("en", "leader").reportTitle, "LEADERS DIRECTORY");
  assert.equal(coachesExportMessages("hr", "leader").allCoaches, "Svi voditelji");
});

pass("manager authorization helpers stay independent of terminology", () => {
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: true }), true);
  assert.equal(
    allowsClubManagerAccess({
      canManageClub: true,
      profile: { role: "coach", is_owner: true },
    }),
    true
  );
});

async function reportChecks() {
  const records = [
    {
      id: "r1",
      clubId: "club-1",
      coachId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      coachName: "Ana Anić",
      trainingSessionId: "s1",
      sessionLabel: "U12",
      groupName: "U12",
      sessionDate: "2026-12-01",
      workDate: "2026-12-01",
      startedAt: "2026-12-01T16:00:00.000Z",
      endedAt: "2026-12-01T17:00:00.000Z",
      durationMinutes: 60,
      status: "approved" as const,
      approvedAt: "2026-12-01T18:00:00.000Z",
      rejectedAt: null,
      rejectionReason: null,
    },
  ];
  const coachDoc = buildWorkHoursReport({
    kind: "monthly-work-hours",
    clubId: "club-1",
    clubName: "Club A",
    timeZone: "Europe/Zagreb",
    generatedAt: "2026-12-02T10:00:00.000Z",
    coachName: null,
    coachFilePart: null,
    records,
    filters: { year: 2026, month: 12, coachId: null, status: "all", page: 1 },
    terminology: "coach",
  });
  const teacherDoc = buildWorkHoursReport({
    kind: "monthly-work-hours",
    clubId: "club-1",
    clubName: "Club A",
    timeZone: "Europe/Zagreb",
    generatedAt: "2026-12-02T10:00:00.000Z",
    coachName: null,
    coachFilePart: null,
    records,
    filters: { year: 2026, month: 12, coachId: null, status: "all", page: 1 },
    terminology: "teacher",
  });
  assert.equal(coachDoc.summary[0]?.value, teacherDoc.summary[0]?.value);
  assert.equal(coachDoc.tables[0]?.rows[0]?.recordedMinutes?.text, "60");
  assert.equal(teacherDoc.tables[0]?.rows[0]?.recordedMinutes?.text, "60");
  assert.equal(teacherDoc.classification, "Teacher Work Hours Report");
  assert.notEqual(teacherDoc.classification, coachDoc.classification);

  const pdf = await buildCoachReportPdf(teacherDoc, "en", "teacher");
  const xlsx = await buildCoachReportWorkbook(teacherDoc, "en", "teacher");
  assert.ok(pdf.byteLength > 100);
  assert.ok(xlsx.byteLength > 100);
  console.log("PASS PDF and Excel terminology keep work-hour totals unchanged");
}

reportChecks()
  .then(() => {
    console.log("Coach terminology C8 tests complete.");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
