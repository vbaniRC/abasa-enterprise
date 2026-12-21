import assert from "node:assert/strict";
import test from "node:test";

import { availabilityState } from "./incident-control";

test("availability is unknown until the server returns a boolean", () => {
  assert.equal(availabilityState(null), "unknown");
  assert.equal(availabilityState({}), "unknown");
  assert.equal(availabilityState({ available: true }), "available");
  assert.equal(availabilityState({ available: false }), "unavailable");
});
