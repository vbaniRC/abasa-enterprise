import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calendarMonthCells,
  formatPaymentsDateInput,
  parsePaymentsDateInput,
  paymentsDateInputIssue,
  shiftIsoDate,
} from "./date-input";
import {
  paymentsCalendarMessages,
  resolvePaymentsApplicationLocale,
} from "./i18n";

describe("membership payments date input", () => {
  it("keeps stored ISO dates and displays the ABASA day-month-year form", () => {
    assert.equal(formatPaymentsDateInput("2027-01-01"), "01.01.2027");
    assert.equal(parsePaymentsDateInput("01.01.2027"), "2027-01-01");
    assert.equal(parsePaymentsDateInput("2027-01-01"), "2027-01-01");
    assert.equal(parsePaymentsDateInput(""), "");
  });

  it("rejects impossible calendar dates", () => {
    assert.equal(parsePaymentsDateInput("31.02.2027"), null);
    assert.equal(parsePaymentsDateInput("2027-02-29"), null);
    assert.equal(paymentsDateInputIssue("31.02.2027"), "impossible");
    assert.equal(paymentsDateInputIssue("next friday"), "format");
  });

  it("moves calendar days without using the local timezone", () => {
    assert.equal(shiftIsoDate("2027-01-01", -1), "2026-12-31");
    assert.equal(shiftIsoDate("2027-03-01", -1), "2027-02-28");
  });

  it("starts the month grid on Monday", () => {
    const cells = calendarMonthCells(2027, 0);
    assert.equal(cells[0], null);
    assert.equal(cells[4], "2027-01-01");
    assert.equal(cells.filter(Boolean).length, 31);
  });

  it("uses English calendar labels for the application language", () => {
    assert.equal(resolvePaymentsApplicationLocale("en"), "en");
    assert.equal(resolvePaymentsApplicationLocale(null), "en");
    const messages = paymentsCalendarMessages("en");
    assert.equal(messages.months[0], "January");
    assert.deepEqual(messages.weekdays, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("keeps Croatian calendar labels available for a later language switch", () => {
    assert.equal(resolvePaymentsApplicationLocale("hr"), "hr");
    const messages = paymentsCalendarMessages("hr-HR");
    assert.equal(messages.months[0], "siječanj");
    assert.equal(messages.weekdays[0], "pon");
  });
});
