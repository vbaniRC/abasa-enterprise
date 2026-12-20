import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { invokeImportMembersBatchLive } from "./persist-members";
import { executeMemberImportLiveRpc } from "./execute";
import {
  isApprovedProductionLivePayload,
  isProductionLiveAuthorizationActive,
  PRODUCTION_LIVE_MAX_WINDOW_MS,
  PRODUCTION_LIVE_PROJECT_ID,
  PRODUCTION_SUPABASE_HOST,
  readProductionLiveAuthorizationEnv,
  type ProductionLiveAuthorizationEnv,
} from "./production-live-authorization";
import type { ImportMemberPersistPayload } from "./types";
import { IMPORT_PRODUCTION_WRITES_ENABLED } from "./types";

const root = dirname(fileURLToPath(import.meta.url));

function openEnv(
  expiresAt: string,
  overrides: Partial<ProductionLiveAuthorizationEnv> = {}
): ProductionLiveAuthorizationEnv {
  return {
    vercelEnv: "production",
    vercelProjectId: PRODUCTION_LIVE_PROJECT_ID,
    supabaseUrl: `https://${PRODUCTION_SUPABASE_HOST}`,
    expiresAt,
    ...overrides,
  };
}

function approvedPayload(
  member: {
    first_name: string;
    last_name: string;
    external_code: string;
  },
  extra: Partial<ImportMemberPersistPayload> = {}
): ImportMemberPersistPayload {
  return {
    club_id: "00000000-0000-4000-8000-000000000101",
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
    ...extra,
  };
}

const lara = approvedPayload({
  first_name: "Lara",
  last_name: "Izmislic",
  external_code: "WIZ2-TEST-003",
});
const niko = approvedPayload({
  first_name: "Niko",
  last_name: "Probic",
  external_code: "WIZ2-TEST-004",
});

test("permanent production write constant stays false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

test("missing expiration keeps production live authorization closed", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(""), now),
    false
  );
  assert.equal(
    isProductionLiveAuthorizationActive(
      readProductionLiveAuthorizationEnv({}),
      now
    ),
    false
  );
});

test("expired and over-long windows stay closed on the supplied server clock", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  assert.equal(
    isProductionLiveAuthorizationActive(
      openEnv("2026-12-20T13:59:59.000Z"),
      now
    ),
    false
  );
  const tooFar = new Date(now.getTime() + PRODUCTION_LIVE_MAX_WINDOW_MS + 1000);
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(tooFar.toISOString()), now),
    false
  );
});

test("an in-window timestamp is active and the next server second closes it", () => {
  const expiresAt = "2026-12-20T14:10:00.000Z";
  const before = new Date("2026-12-20T14:09:59.000Z");
  const after = new Date("2026-12-20T14:10:00.000Z");
  assert.equal(isProductionLiveAuthorizationActive(openEnv(expiresAt), before), true);
  assert.equal(isProductionLiveAuthorizationActive(openEnv(expiresAt), after), false);
});

test("wrong project or host stays closed", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  const expiresAt = "2026-12-20T14:10:00.000Z";
  assert.equal(
    isProductionLiveAuthorizationActive(
      openEnv(expiresAt, { vercelProjectId: "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C" }),
      now
    ),
    false
  );
  assert.equal(
    isProductionLiveAuthorizationActive(
      openEnv(expiresAt, {
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      }),
      now
    ),
    false
  );
  assert.equal(
    isProductionLiveAuthorizationActive(
      openEnv(expiresAt, { vercelEnv: "preview" }),
      now
    ),
    false
  );
});

test("only the two approved members pass the payload check", () => {
  assert.equal(
    isApprovedProductionLivePayload([{ payload: niko }, { payload: lara }]),
    true
  );
  assert.equal(isApprovedProductionLivePayload([{ payload: lara }]), false);
  assert.equal(
    isApprovedProductionLivePayload([
      { payload: lara },
      { payload: niko },
      { payload: lara },
    ]),
    false
  );
  assert.equal(
    isApprovedProductionLivePayload([
      { payload: approvedPayload(lara, { oib: "12345678901" }) },
      { payload: niko },
    ]),
    false
  );
  assert.equal(
    isApprovedProductionLivePayload([
      { payload: approvedPayload(lara, { email: "lara@example.com" }) },
      { payload: niko },
    ]),
    false
  );
  assert.equal(
    isApprovedProductionLivePayload([
      {
        payload: approvedPayload({
          first_name: "Niko",
          last_name: "Probic",
          external_code: "WIZ2-TEST-003",
        }),
      },
      { payload: niko },
    ]),
    false
  );
});

test("live RPC stays uncalled unless authorization was accepted", async () => {
  let calls = 0;
  const rpcClient = {
    rpc: async () => {
      calls += 1;
      return { data: { ok: true }, error: null };
    },
  };
  const refused = await invokeImportMembersBatchLive({
    args: {
      p_run_id: "550e8400-e29b-41d4-a716-446655440000",
      p_rows: [],
      p_payload_fingerprint: "a".repeat(64),
    },
    rpcClient,
  });
  assert.equal(refused.code, "writes_disabled");
  assert.equal(calls, 0);

  const alsoRefused = await executeMemberImportLiveRpc({
    clubId: "00000000-0000-4000-8000-000000000101",
    items: [],
    runId: "550e8400-e29b-41d4-a716-446655440000",
    rpcClient,
  });
  assert.equal(alsoRefused.code, "writes_disabled");
  assert.equal(calls, 0);

  const accepted = await invokeImportMembersBatchLive({
    args: {
      p_run_id: "550e8400-e29b-41d4-a716-446655440000",
      p_rows: [],
      p_payload_fingerprint: "a".repeat(64),
    },
    rpcClient,
    authorizationAccepted: true,
  });
  assert.equal(calls, 1);
  assert.equal(accepted.ok, true);
});

test("the client wizard never receives the expiration setting", () => {
  const wizard = readFileSync(join(root, "../_components/ImportWizard.tsx"), "utf8");
  const page = readFileSync(join(root, "../page.tsx"), "utf8");
  assert.doesNotMatch(wizard, /ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT/);
  assert.doesNotMatch(wizard, /production-live-authorization/);
  assert.match(page, /productionLiveAuthorized=\{productionLiveAuthorized\}/);
  assert.doesNotMatch(page, /expiresAt=/);
});
