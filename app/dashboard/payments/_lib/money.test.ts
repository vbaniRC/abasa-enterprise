import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  divideRoundHalfAwayFromZero,
  formatMoney,
  parseDecimalToMinor,
  parsePercentToBps,
  percentOfMinor,
} from "./money";

describe("membership payments money", () => {
  it("parses decimal amounts into minor units without floats", () => {
    assert.equal(parseDecimalToMinor("40.00", "EUR"), 4000);
    assert.equal(parseDecimalToMinor("40,50", "EUR"), 4050);
    assert.equal(parseDecimalToMinor("100", "JPY"), 100);
  });

  it("rounds half away from zero", () => {
    assert.equal(divideRoundHalfAwayFromZero(5, 2), 3);
    assert.equal(divideRoundHalfAwayFromZero(-5, 2), -3);
    assert.equal(divideRoundHalfAwayFromZero(4, 2), 2);
  });

  it("computes percentages from basis points", () => {
    assert.equal(parsePercentToBps("12.50"), 1250);
    assert.equal(percentOfMinor(4000, 1250), 500);
  });

  it("formats money for display", () => {
    assert.match(formatMoney(9050, "EUR", "en"), /90\.50|90,50/);
  });

  it("falls back when the display locale is structurally invalid", () => {
    assert.equal(formatMoney(12000, "EUR", "hr_HR"), formatMoney(12000, "EUR", "en"));
  });
});
