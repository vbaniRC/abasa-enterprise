import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  evaluateGeneralLiveWindow,
  generalLiveWindowRefusal,
  IMPORT_AUTHORIZATION_INACTIVE_MESSAGE,
  readGeneralLiveWindowEnv,
  readGeneralMemberImportMode,
  resolveMemberImportLiveGate,
} from "./general-member-import";
import { IMPORT_AUTHORIZATION_EXPIRED_MESSAGE } from "./import-error-text";
import { interpretLiveImportResponse } from "./live-import-ui";
import {
  isApprovedProductionLivePayload,
  isClosedDatabaseImportGate,
  PRODUCTION_LIVE_MAX_WINDOW_MS,
} from "./production-live-authorization";
import type { ImportMemberPersistPayload } from "./types";

const START = "2026-12-21T09:00:00.000Z";
const EXPIRY = "2026-12-21T09:30:00.000Z";
const NOW = new Date("2026-12-21T09:10:00.000Z");
const HOST = { trustedHostPassed: true, environmentMatched: true };

function window(authorizedAt: string | undefined, expiresAt: string | undefined) {
  return { authorizedAt, expiresAt };
}

function payload(
  member: { first_name: string; last_name: string; external_code: string }
): ImportMemberPersistPayload {
  return {
    club_id: "8d68c250-ee1d-4f72-b2f1-474078e4a177",
    first_name: member.first_name,
    last_name: member.last_name,
    email: null,
    family_contact_email: null,
    phone: null,
    date_of_birth: null,
    external_code: member.external_code,
    oib: null,
    gender: null,
    address: null,
    active: true,
    email_disposition: "none",
  };
}

test("general live stays disabled unless the flag is exactly 1", () => {
  assert.equal(readGeneralMemberImportMode({}).enabled, false);
  assert.equal(
    readGeneralMemberImportMode({ ABASA_GENERAL_MEMBER_IMPORT: "1" }).enabled,
    true
  );
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: false, emergencyStop: false },
      ...HOST,
      legacyActive: false,
      generalWindowActive: true,
    }),
    "refused"
  );
});

test("a missing or invalid general window fails closed", () => {
  assert.equal(evaluateGeneralLiveWindow(window(undefined, EXPIRY), NOW), "missing");
  assert.equal(evaluateGeneralLiveWindow(window(START, undefined), NOW), "missing");
  assert.equal(
    evaluateGeneralLiveWindow(window(START, "2026-12-21T09:30:00+01:00"), NOW),
    "invalid"
  );
  assert.equal(
    evaluateGeneralLiveWindow(window("tomorrow", EXPIRY), NOW),
    "invalid"
  );
  assert.equal(
    evaluateGeneralLiveWindow(window(EXPIRY, START), NOW),
    "invalid"
  );
  const refusal = generalLiveWindowRefusal("missing");
  assert.equal(refusal?.code, "authorization_inactive");
  assert.equal(refusal?.message, IMPORT_AUTHORIZATION_INACTIVE_MESSAGE);
  assert.doesNotMatch(refusal?.message ?? "", /ABASA_|vercel|supabase|expires/i);
});

test("an expired general window is closed on the server clock, including the exact boundary", () => {
  const expiry = new Date(EXPIRY);
  assert.equal(
    evaluateGeneralLiveWindow(window(START, EXPIRY), new Date(expiry.getTime() - 1)),
    "active"
  );
  assert.equal(evaluateGeneralLiveWindow(window(START, EXPIRY), expiry), "expired");
  assert.equal(
    evaluateGeneralLiveWindow(window(START, EXPIRY), new Date("2026-12-21T09:31:00.000Z")),
    "expired"
  );
  const refusal = generalLiveWindowRefusal("expired");
  assert.equal(refusal?.code, "authorization_expired");
  assert.equal(refusal?.message, IMPORT_AUTHORIZATION_EXPIRED_MESSAGE);
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: true, emergencyStop: false },
      ...HOST,
      legacyActive: false,
      generalWindowActive: false,
    }),
    "refused"
  );
});

test("a window inside 30 minutes is active and one millisecond over is not", () => {
  const startMs = Date.parse(START);
  const exactEnd = new Date(startMs + PRODUCTION_LIVE_MAX_WINDOW_MS).toISOString();
  const overEnd = new Date(startMs + PRODUCTION_LIVE_MAX_WINDOW_MS + 1).toISOString();
  const during = new Date(startMs + 60_000);
  assert.equal(PRODUCTION_LIVE_MAX_WINDOW_MS, 30 * 60 * 1000);
  assert.equal(evaluateGeneralLiveWindow(window(START, exactEnd), during), "active");
  assert.equal(evaluateGeneralLiveWindow(window(START, exactEnd), new Date(startMs)), "active");
  assert.equal(evaluateGeneralLiveWindow(window(START, overEnd), during), "too_long");
  assert.equal(
    evaluateGeneralLiveWindow(window(START, "2026-12-21T11:00:00.000Z"), during),
    "too_long"
  );
  assert.equal(generalLiveWindowRefusal("too_long")?.code, "authorization_inactive");
});

test("a future expiry without a trusted start does not authorize general live", () => {
  const soon = new Date(NOW.getTime() + 10 * 60 * 1000).toISOString();
  assert.equal(evaluateGeneralLiveWindow(window(undefined, soon), NOW), "missing");
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: true, emergencyStop: false },
      ...HOST,
      legacyActive: false,
      generalWindowActive: false,
    }),
    "refused"
  );
});

test("the window is not active before its start and the values are not renewed", () => {
  const input = window(START, EXPIRY);
  const before = evaluateGeneralLiveWindow(
    input,
    new Date(Date.parse(START) - 1)
  );
  const atStart = evaluateGeneralLiveWindow(input, new Date(START));
  assert.equal(before, "not_started");
  assert.equal(atStart, "active");
  assert.deepEqual(input, window(START, EXPIRY));
  assert.equal(generalLiveWindowRefusal("not_started")?.code, "authorization_inactive");
});

test("wrong host or production project refuses general live", () => {
  const enabled = { enabled: true, emergencyStop: false };
  assert.equal(
    resolveMemberImportLiveGate({
      general: enabled,
      trustedHostPassed: false,
      environmentMatched: true,
      legacyActive: false,
      generalWindowActive: true,
    }),
    "refused"
  );
  assert.equal(
    resolveMemberImportLiveGate({
      general: enabled,
      trustedHostPassed: true,
      environmentMatched: false,
      legacyActive: false,
      generalWindowActive: true,
    }),
    "refused"
  );
});

test("an expired window does not call the live RPC", () => {
  const actions = readFileSync(
    "app/dashboard/members/import/_lib/import-actions.ts",
    "utf8"
  );
  const liveFn = actions.slice(actions.indexOf("export async function runMemberImportLive"));
  assert.doesNotMatch(liveFn, /generalLiveWindowRefusal/);
  assert.doesNotMatch(liveFn, /ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT/);
  const deployment = liveFn.indexOf("productionImportDeploymentAllowed");
  const rpc = liveFn.indexOf("createMembersAuthClient");
  assert.ok(deployment !== -1 && rpc !== -1 && deployment < rpc);
  const presentation = interpretLiveImportResponse({
    ok: false,
    persisted: false,
    code: "authorization_expired",
    message: IMPORT_AUTHORIZATION_EXPIRED_MESSAGE,
    runId: "3e890e1b-d917-4bd8-8e2a-eccf6acbce5e",
  });
  assert.equal(presentation.kind, "closed_gate");
  assert.equal(presentation.message, IMPORT_AUTHORIZATION_EXPIRED_MESSAGE);
  assert.notEqual(presentation.kind, "unknown");
});

test("the application emergency stop overrides an open general window", () => {
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: true, emergencyStop: true },
      ...HOST,
      legacyActive: true,
      generalWindowActive: true,
    }),
    "emergency_stop"
  );
  assert.equal(
    isClosedDatabaseImportGate({ code: "database_emergency_stop" }),
    true
  );
});

test("an active application window does not override a closed database grant", () => {
  assert.equal(evaluateGeneralLiveWindow(window(START, EXPIRY), NOW), "active");
  assert.equal(
    isClosedDatabaseImportGate({ code: "club_authorization_expired" }),
    true
  );
  assert.equal(isClosedDatabaseImportGate({ code: "legacy_gate_blocked" }), true);
  assert.equal(isClosedDatabaseImportGate({ code: "club_not_authorized" }), true);
});

test("the general window has no client club argument", () => {
  const gate = resolveMemberImportLiveGate({
    general: { enabled: true, emergencyStop: false },
    ...HOST,
    legacyActive: false,
    generalWindowActive: true,
  });
  assert.equal(gate, "general");
  const source = readFileSync(
    "app/dashboard/members/import/_lib/import-actions.ts",
    "utf8"
  );
  const liveFn = source.slice(source.indexOf("export async function runMemberImportLive"));
  assert.match(liveFn, /const clubId = access\.clubId/);
  assert.doesNotMatch(liveFn, /ABASA_PRODUCTION_LIVE_IMPORT_AUTHORIZED_AT/);
  const wizard = readFileSync(
    "app/dashboard/members/import/_components/ImportWizard.tsx",
    "utf8"
  );
  assert.doesNotMatch(wizard, /AUTHORIZED_AT|EXPIRES_AT/);
});

test("the legacy two-member path stays intact when general live is off", () => {
  assert.equal(
    resolveMemberImportLiveGate({
      general: { enabled: false, emergencyStop: false },
      ...HOST,
      legacyActive: true,
      generalWindowActive: true,
    }),
    "legacy"
  );
  assert.equal(
    isApprovedProductionLivePayload([
      {
        payload: payload({
          first_name: "Lara",
          last_name: "Izmislic",
          external_code: "WIZ2-TEST-003",
        }),
      },
      {
        payload: payload({
          first_name: "Niko",
          last_name: "Probic",
          external_code: "WIZ2-TEST-004",
        }),
      },
    ]),
    true
  );
  assert.equal(
    isApprovedProductionLivePayload([
      {
        payload: payload({
          first_name: "Ana",
          last_name: "Horvat",
          external_code: "NEW-001",
        }),
      },
    ]),
    false
  );
});

test("requests on either side of expiry do not extend the window", async () => {
  const input = window(START, EXPIRY);
  const expiryMs = Date.parse(EXPIRY);
  const [before, atExpiry] = await Promise.all([
    Promise.resolve(evaluateGeneralLiveWindow(input, new Date(expiryMs - 1))),
    Promise.resolve(evaluateGeneralLiveWindow(input, new Date(expiryMs))),
  ]);
  assert.equal(before, "active");
  assert.equal(atExpiry, "expired");
  assert.equal(input.authorizedAt, START);
  assert.equal(input.expiresAt, EXPIRY);
  const read = readGeneralLiveWindowEnv({
    ABASA_PRODUCTION_LIVE_IMPORT_AUTHORIZED_AT: START,
    ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT: EXPIRY,
  });
  assert.deepEqual(read, window(START, EXPIRY));
});
