import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import { readMembershipPaymentsWritesEnabled } from "./gate";
import { getPaymentProvider } from "./provider";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

describe("membership payments security contract", () => {
  it("keeps writes closed unless the env value is exactly true", () => {
    assert.equal(readMembershipPaymentsWritesEnabled({}), false);
    assert.equal(
      readMembershipPaymentsWritesEnabled({
        MEMBERSHIP_PAYMENTS_WRITES_ENABLED: "TRUE",
      }),
      false
    );
    assert.equal(
      readMembershipPaymentsWritesEnabled({
        MEMBERSHIP_PAYMENTS_WRITES_ENABLED: "true",
      }),
      true
    );
  });

  it("authorizes existing manager roles and rejects coaches", () => {
    assert.equal(isClubManagerProfile({ role: "owner", is_owner: false }), true);
    assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
    assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  });

  it("does not activate Stripe", async () => {
    await assert.rejects(() =>
      getPaymentProvider("stripe").initiate({
        provider: "stripe",
        clubId: "club",
        chargeIds: [],
        amountMinor: 100,
        currency: "EUR",
      })
    );
  });

  it("keeps server actions manager-gated and club-scoped", () => {
    const actions = read("app/dashboard/payments/_lib/actions.ts");
    const layout = read("app/dashboard/payments/layout.tsx");
    const migration = read(
      "supabase/migrations/20261225120000_membership_payments_v1.sql"
    );
    assert.match(actions, /requireClubManager/);
    assert.match(actions, /record_membership_payment/);
    assert.match(actions, /reverse_membership_payment/);
    assert.match(actions, /replace_group_membership_fee/);
    assert.match(migration, /replace_group_membership_fee/);
    assert.doesNotMatch(actions, /membership_payment_allocations"\)\.insert/);
    assert.match(actions, /clubId/);
    assert.doesNotMatch(actions, /formData\.get\("club_id"\)/);
    assert.match(layout, /ManagerOnlyGate/);
    assert.match(migration, /writes_enabled boolean not null default false/);
    assert.match(migration, /enable row level security/);
    assert.doesNotMatch(migration, /references public\.members\s*\(/);
    assert.match(
      read("supabase/migrations/20261224150000_members_safe_reset_v1.sql"),
      /payments/
    );
  });
});
