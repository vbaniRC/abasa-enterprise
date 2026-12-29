import assert from "node:assert/strict";

import {
  effectiveCoachLabel,
  mapSubstitutionState,
  originalCoachLabel,
} from "@/app/dashboard/training-sessions/_lib/substitutions";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("substitution state maps original and effective coaches", () => {
  const state = mapSubstitutionState({
    ok: true,
    started: false,
    can_manage: true,
    can_conduct: true,
    blocked_reason: null,
    active: {
      id: "sub-1",
      original_coach_id: "coach-a",
      substitute_coach_id: "coach-c",
      original_coach_name: "Ana Coach",
      substitute_coach_name: "Cvita Coach",
      reason: "Unavailable",
      effective_at: "2026-12-21T10:00:00Z",
      status: "active",
      created_at: "2026-12-21T10:00:00Z",
    },
    assigned: [
      {
        coach_id: "coach-a",
        profile_id: "profile-a",
        coach_name: "Ana Coach",
        effective: false,
      },
      {
        coach_id: "coach-b",
        profile_id: "profile-b",
        coach_name: "Boris Coach",
        effective: true,
      },
    ],
    history: [],
    audit: [],
  });

  assert.ok(state);
  assert.equal(originalCoachLabel(state), "Ana Coach");
  assert.equal(effectiveCoachLabel(state), "Cvita Coach, Boris Coach");
});

pass("missing substitution payload is rejected", () => {
  assert.equal(mapSubstitutionState({ ok: false }), null);
  assert.equal(originalCoachLabel(null), "Assigned coach");
});
