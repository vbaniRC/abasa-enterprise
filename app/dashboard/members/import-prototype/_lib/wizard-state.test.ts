import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildDemo,
  SUGGESTED_MAPPING,
} from "@/app/dashboard/members/import-prototype/_lib/demo-data";
import {
  canAdvance,
  demonstrationStatus,
  excelExtension,
  mappingIssues,
  shouldConfirmCancel,
  summariseImport,
  wizardProgressPercent,
} from "@/app/dashboard/members/import-prototype/_lib/wizard-state";

const baseAdvance = {
  step: 1 as const,
  fileValid: false,
  mapping: { ...SUGGESTED_MAPPING },
  previewConfirmed: false,
  duplicates: [],
  decisions: {},
  summaryConfirmed: false,
  phase: "idle" as const,
};

describe("excel file names", () => {
  it("accepts xlsx and xls only", () => {
    assert.equal(excelExtension("Roster.xlsx"), "xlsx");
    assert.equal(excelExtension(" Roster.XLS "), "xls");
    assert.equal(excelExtension("roster.csv"), null);
    assert.equal(excelExtension("roster.xlsx.txt"), null);
    assert.equal(excelExtension("roster.xlsm"), null);
  });
});

describe("column mapping", () => {
  it("accepts the suggested mapping", () => {
    assert.deepEqual(mappingIssues(SUGGESTED_MAPPING), []);
  });

  it("blocks a missing required column and a repeated column", () => {
    const missing = { ...SUGGESTED_MAPPING, memberCode: "" };
    assert.match(mappingIssues(missing).join(" "), /Member code/);

    const conflict = { ...SUGGESTED_MAPPING, lastName: "First name" };
    assert.match(mappingIssues(conflict).join(" "), /more than once/);
  });
});

describe("wizard gates", () => {
  it("requires a valid file, preview confirmation, decisions, and summary confirmation", () => {
    assert.equal(canAdvance(baseAdvance), false);
    assert.equal(canAdvance({ ...baseAdvance, fileValid: true }), true);

    const demo = buildDemo("club.xlsx");
    assert.equal(
      canAdvance({
        ...baseAdvance,
        step: 3,
        fileValid: true,
        duplicates: demo.duplicates,
      }),
      false
    );
    assert.equal(
      canAdvance({
        ...baseAdvance,
        step: 3,
        previewConfirmed: true,
        duplicates: demo.duplicates,
      }),
      true
    );
    assert.equal(
      canAdvance({
        ...baseAdvance,
        step: 4,
        duplicates: demo.duplicates,
        decisions: { "dup-luka": "skip" },
      }),
      false
    );
    assert.equal(
      canAdvance({
        ...baseAdvance,
        step: 4,
        duplicates: demo.duplicates,
        decisions: { "dup-luka": "skip", "dup-petra": "review" },
      }),
      true
    );
    assert.equal(canAdvance({ ...baseAdvance, step: 5 }), false);
    assert.equal(
      canAdvance({ ...baseAdvance, step: 5, summaryConfirmed: true }),
      true
    );
    assert.equal(canAdvance({ ...baseAdvance, step: 6, phase: "running" }), false);
    assert.equal(canAdvance({ ...baseAdvance, step: 6, phase: "done" }), true);
  });

  it("opens the next step immediately when the sample has no duplicates", () => {
    const clean = buildDemo("clean-roster.xlsx");
    assert.equal(clean.duplicates.length, 0);
    assert.equal(
      canAdvance({
        ...baseAdvance,
        step: 4,
        duplicates: clean.duplicates,
      }),
      true
    );
  });

  it("moves wizard progress by step and keeps it separate from the demonstration", () => {
    assert.equal(wizardProgressPercent(1), 17);
    assert.equal(wizardProgressPercent(6), 100);
    assert.equal(demonstrationStatus(0.1, false), "Reading the sample roster");
    assert.equal(demonstrationStatus(0.5, false), "Checking the sample rows");
    assert.equal(demonstrationStatus(0.9, false), "Finishing the demonstration");
    assert.equal(demonstrationStatus(0.2, true), "Demonstration complete");
  });

  it("asks before cancelling once a file or later step would be lost", () => {
    assert.equal(
      shouldConfirmCancel({ step: 1, fileName: null, phase: "idle" }),
      false
    );
    assert.equal(
      shouldConfirmCancel({ step: 1, fileName: "club.xlsx", phase: "idle" }),
      true
    );
    assert.equal(
      shouldConfirmCancel({ step: 4, fileName: "club.xlsx", phase: "running" }),
      false
    );
    assert.equal(
      shouldConfirmCancel({ step: 6, fileName: "club.xlsx", phase: "done" }),
      false
    );
  });
});

describe("summary counts", () => {
  it("counts ready, skipped, and attention rows from explicit decisions", () => {
    const demo = buildDemo("club.xlsx");
    const summary = summariseImport(demo.rows, demo.duplicates, {
      "dup-luka": "import",
      "dup-petra": "skip",
    });

    assert.equal(summary.total, 5);
    assert.equal(summary.ready, 3);
    assert.equal(summary.skipped, 1);
    assert.equal(summary.attention, 1);

    const reviewed = summariseImport(demo.rows, demo.duplicates, {
      "dup-luka": "review",
      "dup-petra": "review",
    });
    assert.equal(reviewed.ready, 2);
    assert.equal(reviewed.skipped, 0);
    assert.equal(reviewed.attention, 3);
  });
});
