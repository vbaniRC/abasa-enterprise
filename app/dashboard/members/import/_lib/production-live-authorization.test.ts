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
  readTrustedRequestHost,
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

test("an in-window timestamp is active only for a-basa.com and the next server second closes it", () => {
  const expiresAt = "2026-12-20T14:10:00.000Z";
  const before = new Date("2026-12-20T14:09:59.000Z");
  const after = new Date("2026-12-20T14:10:00.000Z");
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(expiresAt), before, "a-basa.com"),
    true
  );
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(expiresAt), before, null),
    false
  );
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(expiresAt), after, "a-basa.com"),
    false
  );
});

test("canonical host is accepted only when every other authorization condition passes", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  const expiresAt = "2026-12-20T14:10:00.000Z";
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(expiresAt), now, "a-basa.com"),
    true
  );
  const normalized = readTrustedRequestHost({
    get: (name) => (name === "host" ? "A-BASA.COM" : null),
  });
  assert.equal(normalized, "a-basa.com");
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(expiresAt), now, normalized),
    true
  );
  assert.equal(
    isProductionLiveAuthorizationActive(
      openEnv(expiresAt, { vercelProjectId: "prj_other" }),
      now,
      "a-basa.com"
    ),
    false
  );
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(""), now, "a-basa.com"),
    false
  );
});

test("non-canonical, deployment, and missing hosts are rejected", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  const env = openEnv("2026-12-20T14:10:00.000Z");
  const rejected = [
    "www.a-basa.com",
    "abasa-enterprise-p02qfp1t4-robert-crevatinis-projects.vercel.app",
    "abasa-enterprise-libv.vercel.app",
    "localhost",
    "localhost:3000",
    "a-basa.com:443",
    "a-basa.com, evil.com",
    null,
    "",
  ];
  for (const host of rejected) {
    assert.equal(isProductionLiveAuthorizationActive(env, now, host), false);
  }
});

test("a spoofed forwarded host cannot replace the platform host", () => {
  const seen: string[] = [];
  const host = readTrustedRequestHost({
    get(name: string) {
      seen.push(name);
      if (name === "x-forwarded-host") return "a-basa.com";
      if (name === "host") {
        return "abasa-enterprise-p02qfp1t4-robert-crevatinis-projects.vercel.app";
      }
      return null;
    },
  });
  assert.deepEqual(seen, ["host"]);
  assert.equal(
    isProductionLiveAuthorizationActive(
      openEnv("2026-12-20T14:10:00.000Z"),
      new Date("2026-12-20T14:00:00.000Z"),
      host
    ),
    false
  );
  assert.equal(readTrustedRequestHost({ get: () => null }), null);
  assert.equal(
    readTrustedRequestHost({ get: (name) => (name === "host" ? "a-basa.com" : "evil.com") }),
    "a-basa.com"
  );
});

test("host validation failure does not call the live RPC", async () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  const env = openEnv("2026-12-20T14:10:00.000Z");
  let calls = 0;
  const rpcClient = {
    rpc: async () => {
      calls += 1;
      return { data: { ok: true }, error: null };
    },
  };
  const allowed = isProductionLiveAuthorizationActive(
    env,
    now,
    "www.a-basa.com"
  );
  const result = await executeMemberImportLiveRpc({
    clubId: "00000000-0000-4000-8000-000000000101",
    items: [],
    runId: "550e8400-e29b-41d4-a716-446655440000",
    rpcClient,
    authorizationAccepted: allowed,
  });
  assert.equal(allowed, false);
  assert.equal(calls, 0);
  assert.equal(result.code, "writes_disabled");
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
  const actions = readFileSync(join(root, "import-actions.ts"), "utf8");
  const liveFn = actions.slice(actions.indexOf("export async function runMemberImportLive"));
  const signature = liveFn.slice(0, liveFn.indexOf(")"));
  assert.match(liveFn, /readTrustedRequestHost\(headers\(\)\)/);
  assert.doesNotMatch(signature, /host/i);
  assert.doesNotMatch(liveFn, /x-forwarded-host/);
  assert.doesNotMatch(wizard, /production-live-authorization/);
  assert.match(page, /productionLiveAuthorized=\{productionLiveAuthorized\}/);
  assert.doesNotMatch(page, /expiresAt=/);
});
