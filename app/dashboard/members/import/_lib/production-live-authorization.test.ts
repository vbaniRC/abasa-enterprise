import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { suggestColumnMapping } from "./column-mapping";
import { executeMemberImportLiveRpc } from "./execute";
import { parseManualResolutionEnvelope } from "./manual-resolution";
import { parseImportFile } from "./parse";
import { buildImportRows } from "./pipeline";
import {
  invokeImportMembersBatchLive,
  persistImportMembersBatch,
} from "./persist-members";
import { prepareImportRowsForExecute } from "./preflight-recheck";
import { clearIneligibleImportSelection } from "./selection";
import {
  evaluateProductionLiveAuthorization,
  explainProductionLivePayloadMismatch,
  isApprovedProductionLivePayload,
  isClosedDatabaseImportGate,
  isProductionLiveAuthorizationActive,
  productionImportDeploymentAllowed,
  resolveProductionLiveHost,
  productionLiveRefusalRecord,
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

test("the server clock accepts a 30 minute window and rejects one millisecond more", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  assert.equal(PRODUCTION_LIVE_MAX_WINDOW_MS, 30 * 60 * 1000);
  const exact = new Date(now.getTime() + PRODUCTION_LIVE_MAX_WINDOW_MS).toISOString();
  const over = new Date(now.getTime() + PRODUCTION_LIVE_MAX_WINDOW_MS + 1).toISOString();
  const headers = {
    get(name: string) {
      if (name === "host" || name === "x-forwarded-host") return "a-basa.com";
      if (name === "origin") return "https://a-basa.com";
      return null;
    },
  };
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(exact), now, "a-basa.com"),
    true
  );
  assert.equal(
    evaluateProductionLiveAuthorization(openEnv(exact), now, headers).active,
    true
  );
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(over), now, "a-basa.com"),
    false
  );
  const rejected = evaluateProductionLiveAuthorization(openEnv(over), now, headers);
  assert.equal(rejected.active, false);
  assert.equal(rejected.reason, "AUTHORIZATION_DISABLED");
  assert.equal(rejected.trustedHostPassed, true);
  assert.equal(rejected.expiryPassed, false);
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
  const decision = evaluateProductionLiveAuthorization(
    openEnv("2026-12-20T14:10:00.000Z"),
    new Date("2026-12-20T14:00:00.000Z"),
    {
      get(name: string) {
        seen.push(name);
        if (name === "x-forwarded-host") return "a-basa.com";
        if (name === "host") {
          return "abasa-enterprise-p02qfp1t4-robert-crevatinis-projects.vercel.app";
        }
        if (name === "origin") return "https://a-basa.com";
        return null;
      },
    }
  );
  assert.deepEqual(seen, ["host", "x-forwarded-host", "origin"]);
  assert.equal(decision.active, false);
  assert.equal(decision.reason, "HOST_UNTRUSTED");
  assert.equal(decision.trustedHostPassed, false);
  assert.equal(readTrustedRequestHost({ get: () => null }), null);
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
    "import.a-basa.com"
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
  assert.match(liveFn, /productionImportDeploymentAllowed\(/);
  assert.doesNotMatch(page, /evaluateProductionLiveAuthorization\(/);
  assert.doesNotMatch(signature, /host/i);
  assert.doesNotMatch(liveFn, /x-forwarded-host/);
  assert.doesNotMatch(page, /x-forwarded-host/);
  assert.doesNotMatch(page, /ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT/);
  assert.match(page, /managerImportEnabled/);
  assert.doesNotMatch(page, /expiresAt=/);
  assert.ok(liveFn.indexOf("code: \"forbidden\"") < liveFn.indexOf("rpcClient.rpc"));
  assert.match(liveFn, /reason: "USER_UNAUTHORIZED"/);
  assert.match(liveFn, /reason: "DATABASE_GATE_CLOSED"/);
  assert.doesNotMatch(liveFn, /isApprovedProductionLivePayload/);
});

const NOW = new Date("2026-12-20T14:00:00.000Z");
const OPEN_UNTIL = "2026-12-20T14:10:00.000Z";
const RUN_ID = "3e890e1b-d917-4bd8-8e2a-eccf6acbce5e";

function headerList(values: Record<string, string | null>): {
  get(name: string): string | null;
} {
  return {
    get(name: string) {
      return Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : null;
    },
  };
}

function decide(values: Record<string, string | null>, env = openEnv(OPEN_UNTIL), now = NOW) {
  return evaluateProductionLiveAuthorization(env, now, headerList(values));
}

test("both production hosts are accepted only when host, forwarded host, and origin agree", () => {
  const now = new Date("2026-12-20T14:00:00.000Z");
  const expiresAt = "2026-12-20T14:10:00.000Z";
  const apex = {
    host: "a-basa.com",
    "x-forwarded-host": "a-basa.com",
    origin: "https://a-basa.com",
  };
  const www = {
    host: "WWW.A-BASA.COM",
    "x-forwarded-host": "www.a-basa.com",
    origin: "https://www.a-basa.com",
  };
  assert.equal(resolveProductionLiveHost(headerList(apex)).reason, "ok");
  assert.equal(resolveProductionLiveHost(headerList(apex)).trustedHost, "a-basa.com");
  assert.equal(decide(apex).active, true);
  assert.equal(decide(apex).reason, "authorized");
  assert.equal(resolveProductionLiveHost(headerList(www)).reason, "ok");
  assert.equal(resolveProductionLiveHost(headerList(www)).trustedHost, "www.a-basa.com");
  assert.equal(decide(www).active, true);
  assert.equal(decide(www).reason, "authorized");
  assert.equal(
    isProductionLiveAuthorizationActive(openEnv(expiresAt), now, "www.a-basa.com"),
    true
  );
  assert.equal(
    productionImportDeploymentAllowed(openEnv(expiresAt), true),
    true
  );

  const rejected = [
    {
      name: "unauthorized host",
      headers: { host: "example.com", "x-forwarded-host": "example.com", origin: "https://example.com" },
      reason: "HOST_MISMATCH",
    },
    {
      name: "preview host",
      headers: {
        host: "abasa-enterprise-p02qfp1t4-robert-crevatinis-projects.vercel.app",
      },
      reason: "HOST_MISMATCH",
    },
    {
      name: "www forwarded host does not match apex",
      headers: {
        host: "a-basa.com",
        "x-forwarded-host": "www.a-basa.com",
        origin: "https://a-basa.com",
      },
      reason: "HOST_UNTRUSTED",
    },
    {
      name: "apex forwarded host does not match www",
      headers: {
        host: "www.a-basa.com",
        "x-forwarded-host": "a-basa.com",
        origin: "https://www.a-basa.com",
      },
      reason: "HOST_UNTRUSTED",
    },
    {
      name: "www origin does not match apex",
      headers: {
        host: "a-basa.com",
        "x-forwarded-host": "a-basa.com",
        origin: "https://www.a-basa.com",
      },
      reason: "HOST_AMBIGUOUS",
    },
    {
      name: "apex origin does not match www",
      headers: {
        host: "www.a-basa.com",
        "x-forwarded-host": "www.a-basa.com",
        origin: "https://a-basa.com",
      },
      reason: "HOST_AMBIGUOUS",
    },
  ];
  for (const entry of rejected) {
    const decision = decide(entry.headers);
    assert.equal(decision.active, false, entry.name);
    assert.equal(decision.reason, entry.reason, entry.name);
  }

  const wwwPreview = decide(www, openEnv(expiresAt, { vercelEnv: "preview" }));
  assert.equal(wwwPreview.active, false);
  assert.equal(wwwPreview.reason, "AUTHORIZATION_DISABLED");
  assert.equal(
    productionImportDeploymentAllowed(
      openEnv(expiresAt, { vercelEnv: "preview" }),
      true
    ),
    false
  );
  assert.equal(
    productionImportDeploymentAllowed(
      openEnv(expiresAt, { vercelProjectId: "prj_other" }),
      true
    ),
    false
  );
  assert.equal(
    isClosedDatabaseImportGate({
      code: "database_emergency_stop",
      message: "Member import is stopped. No members were inserted.",
    }),
    true
  );
});

test("aligned canonical host is the same decision for visibility and execution", async () => {
  const values = {
    host: "a-basa.com",
    "x-forwarded-host": "a-basa.com",
    origin: "https://a-basa.com",
  };
  const visible = decide(values);
  const execution = decide(values);
  assert.deepEqual(execution, visible);
  assert.equal(visible.active, true);
  assert.equal(visible.reason, "authorized");
  assert.equal(visible.trustedHostPassed, true);
  assert.equal(visible.expiryPassed, true);
  let calls = 0;
  const result = await executeMemberImportLiveRpc({
    clubId: "00000000-0000-4000-8000-000000000101",
    items: [
      { rowNumber: 2, payload: lara },
      { rowNumber: 3, payload: niko },
    ],
    runId: RUN_ID,
    rpcClient: {
      rpc: async () => {
        calls += 1;
        return { data: { ok: true }, error: null };
      },
    },
    authorizationAccepted: execution.active,
  });
  assert.equal(calls, 1);
  assert.equal(result.ok, true);
  assert.equal(
    isApprovedProductionLivePayload([
      { payload: lara },
      { payload: niko },
    ]),
    true
  );
});

test("host disagreements and unlisted names fail closed before the RPC", async () => {
  const cases: Array<{
    name: string;
    headers: Record<string, string | null>;
    reason: string;
  }> = [
    { name: "missing host", headers: {}, reason: "HOST_UNTRUSTED" },
    {
      name: "forwarded only",
      headers: { "x-forwarded-host": "a-basa.com", origin: "https://a-basa.com" },
      reason: "HOST_UNTRUSTED",
    },
    {
      name: "forged forwarded host",
      headers: {
        host: "abasa-enterprise-libv.vercel.app",
        "x-forwarded-host": "a-basa.com",
        origin: "https://a-basa.com",
      },
      reason: "HOST_UNTRUSTED",
    },
    {
      name: "contradictory forwarded host",
      headers: {
        host: "a-basa.com",
        "x-forwarded-host": "www.a-basa.com",
        origin: "https://a-basa.com",
      },
      reason: "HOST_UNTRUSTED",
    },
    {
      name: "unauthorized origin",
      headers: {
        host: "a-basa.com",
        "x-forwarded-host": "a-basa.com",
        origin: "https://evil.example",
      },
      reason: "HOST_AMBIGUOUS",
    },
    {
      name: "listed host",
      headers: { host: "a-basa.com, evil.com" },
      reason: "HOST_AMBIGUOUS",
    },
    {
      name: "ported host",
      headers: { host: "a-basa.com:443" },
      reason: "HOST_AMBIGUOUS",
    },
    {
      name: "preview deployment",
      headers: { host: "abasa-enterprise-p02qfp1t4-robert-crevatinis-projects.vercel.app" },
      reason: "HOST_MISMATCH",
    },
    { name: "localhost", headers: { host: "localhost" }, reason: "HOST_MISMATCH" },
    { name: "subdomain", headers: { host: "import.a-basa.com" }, reason: "HOST_MISMATCH" },
    { name: "unrelated domain", headers: { host: "example.com" }, reason: "HOST_MISMATCH" },
  ];
  for (const entry of cases) {
    const decision = decide(entry.headers);
    assert.equal(decision.active, false, entry.name);
    assert.equal(decision.reason, entry.reason, entry.name);
    let calls = 0;
    const result = await executeMemberImportLiveRpc({
      clubId: "00000000-0000-4000-8000-000000000101",
      items: [{ rowNumber: 2, payload: lara }, { rowNumber: 3, payload: niko }],
      runId: RUN_ID,
      rpcClient: {
        rpc: async () => {
          calls += 1;
          return { data: { ok: true }, error: null };
        },
      },
      authorizationAccepted: decision.active,
    });
    assert.equal(calls, 0, entry.name);
    assert.equal(result.persisted, false, entry.name);
  }
});

test("expiry, environment, and a repeated refusal stay off the RPC", async () => {
  const canonical = {
    host: "a-basa.com",
    "x-forwarded-host": "a-basa.com",
    origin: "https://a-basa.com",
  };
  const expired = decide(canonical, openEnv("2026-12-20T13:59:59.000Z"));
  assert.equal(expired.reason, "AUTHORIZATION_EXPIRED");
  assert.equal(expired.trustedHostPassed, true);
  assert.equal(expired.expiryPassed, false);
  const missing = decide(canonical, openEnv(""));
  assert.equal(missing.reason, "AUTHORIZATION_DISABLED");
  const preview = decide(canonical, openEnv(OPEN_UNTIL, { vercelEnv: "preview" }));
  assert.equal(preview.reason, "AUTHORIZATION_DISABLED");
  assert.equal(preview.expiryPassed, true);
  const otherProject = decide(
    canonical,
    openEnv(OPEN_UNTIL, { vercelProjectId: "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C" })
  );
  assert.equal(otherProject.reason, "AUTHORIZATION_DISABLED");
  let calls = 0;
  const rpcClient = {
    rpc: async () => {
      calls += 1;
      return { data: { ok: true }, error: null };
    },
  };
  for (const decision of [expired, expired]) {
    const result = await executeMemberImportLiveRpc({
      clubId: "00000000-0000-4000-8000-000000000101",
      items: [{ rowNumber: 2, payload: lara }, { rowNumber: 3, payload: niko }],
      runId: RUN_ID,
      rpcClient,
      authorizationAccepted: decision.active,
    });
    assert.equal(result.code, "writes_disabled");
  }
  assert.equal(calls, 0);
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

test("allowlist still rejects any change to the two approved members", () => {
  assert.equal(
    isApprovedProductionLivePayload([
      { payload: lara },
      { payload: niko },
      { payload: approvedPayload({ first_name: "Iva", last_name: "Horvat", external_code: "WIZ2-TEST-005" }) },
    ]),
    false
  );
  assert.equal(
    isApprovedProductionLivePayload([
      { payload: approvedPayload(lara, { external_code: "WIZ2-TEST-009" }) },
      { payload: niko },
    ]),
    false
  );
});

test("closed database gate is classified without treating it as a host refusal", () => {
  assert.equal(
    isClosedDatabaseImportGate({
      code: "writes_disabled",
      message: "Database member import writes are disabled.",
    }),
    true
  );
  assert.equal(
    isClosedDatabaseImportGate({
      code: "writes_disabled",
      message: "Production live authorization is not active (IMPORT_PRODUCTION_WRITES_ENABLED=false). Live RPC was not called.",
    }),
    false
  );
  assert.equal(
    isClosedDatabaseImportGate({
      code: "club_not_authorized",
      message: "This club is not authorized for member import. No members were inserted.",
    }),
    true
  );
  assert.equal(
    isClosedDatabaseImportGate({
      code: "database_emergency_stop",
      message: "Member import is stopped. No members were inserted.",
    }),
    true
  );
  assert.equal(
    isClosedDatabaseImportGate({
      code: "club_authorization_expired",
      message: "Member import authorization has expired. No members were inserted.",
    }),
    true
  );
  assert.equal(
    isClosedDatabaseImportGate({
      code: "legacy_gate_blocked",
      message: "The legacy global import flag cannot authorize a club import. No members were inserted.",
    }),
    true
  );
});

test("refusal diagnostics omit secrets, payloads, and untrusted host text", () => {
  const record = productionLiveRefusalRecord({
    now: NOW,
    runId: RUN_ID,
    deploymentId: "dpl_BoqJSxCgAMr3qthzS35KiHTqopz8",
    reason: "HOST_UNTRUSTED",
    trustedHostPassed: false,
    expiryPassed: true,
    payloadApproved: false,
    rpcReached: false,
  });
  assert.equal(record.timestamp, "2026-12-20T14:00:00.000Z");
  assert.equal(record.correlationId, RUN_ID);
  assert.equal(record.deploymentId, "dpl_BoqJSxCgAMr3qthzS35KiHTqopz8");
  assert.equal(record.decision, "refused");
  assert.equal(record.reason, "HOST_UNTRUSTED");
  assert.equal(record.rpcReached, false);
  const unsafe = productionLiveRefusalRecord({
    now: NOW,
    runId: "not-a-uuid",
    deploymentId: "secret-value",
    reason: "authorized",
    trustedHostPassed: false,
    expiryPassed: false,
    payloadApproved: false,
    rpcReached: false,
  });
  assert.equal(unsafe.correlationId, null);
  assert.equal(unsafe.deploymentId, null);
  assert.equal(unsafe.reason, "OTHER_AUTHORIZATION_FAILURE");
  const keys = Object.keys(record);
  for (const forbidden of ["cookie", "password", "payload", "email", "host", "origin", "members"]) {
    assert.equal(keys.includes(forbidden), false);
  }
  assert.doesNotMatch(JSON.stringify(record), /Lara|WIZ2|cookie=|Bearer /);
  const classified = productionLiveRefusalRecord({
    now: NOW,
    runId: RUN_ID,
    deploymentId: "dpl_ABX9QFanYzNetdNLMtyUF4G6p2AP",
    reason: "PAYLOAD_NOT_APPROVED",
    trustedHostPassed: true,
    expiryPassed: true,
    payloadApproved: false,
    rpcReached: false,
    mismatch: "IDENTITY",
  });
  assert.equal(classified.mismatch, "IDENTITY");
  assert.equal(classified.reason, "PAYLOAD_NOT_APPROVED");
  const hidden = productionLiveRefusalRecord({
    now: NOW,
    runId: RUN_ID,
    deploymentId: "dpl_ABX9QFanYzNetdNLMtyUF4G6p2AP",
    reason: "PAYLOAD_NOT_APPROVED",
    trustedHostPassed: true,
    expiryPassed: true,
    payloadApproved: false,
    rpcReached: false,
    mismatch: "Lara Izmislic",
  });
  assert.equal(hidden.mismatch, undefined);
  assert.doesNotMatch(JSON.stringify(hidden), /Lara|Izmislic/);
});

test("the approved workbook reaches the live RPC even when the client mapping is wrong", async () => {
  const buf = readFileSync(join(root, "__fixtures__/wiz2-live-candidates.xlsx"));
  const sheet = await parseImportFile(buf, "wiz2-live-candidates.xlsx");
  const built = clearIneligibleImportSelection(
    buildImportRows(sheet, suggestColumnMapping(sheet.headers), [])
  );
  const swapped = built.map((row) => ({
    ...row,
    mapped: {
      ...row.mapped,
      first_name: row.mapped.last_name,
      last_name: row.mapped.first_name,
      external_code: null,
    },
  }));
  const wrongMapping = swapped.map((row) => ({
    rowNumber: row.rowNumber,
    payload: {
      club_id: "club",
      first_name: row.mapped.first_name ?? "",
      last_name: row.mapped.last_name ?? "",
      external_code: row.mapped.external_code,
      active: true as const,
      email_disposition: "none" as const,
      email: null,
      family_contact_email: null,
      phone: null,
      date_of_birth: null,
      oib: null,
      gender: null,
      address: null,
    },
  }));
  assert.equal(isApprovedProductionLivePayload(wrongMapping), false);
  assert.equal(explainProductionLivePayloadMismatch(wrongMapping), "IDENTITY");

  const envelope = JSON.stringify({
    version: 1,
    rows: swapped,
    decisions: { pairs: {}, clusters: {}, rows: {} },
    recommendations: {},
  });
  const parsed = parseManualResolutionEnvelope(envelope);
  if (parsed.ok === false) throw new Error(parsed.message);
  const { preflight, rows } = prepareImportRowsForExecute(parsed.rows, [], {
    rosterComplete: true,
  });
  assert.equal(preflight.ok, true);
  const plan = persistImportMembersBatch({ clubId: "club", rows, mode: "live" });
  const items = plan.outcomes
    .filter((outcome) => outcome.payload != null)
    .map((outcome) => ({ rowNumber: outcome.rowNumber, payload: outcome.payload! }));
  assert.equal(isApprovedProductionLivePayload(items), true);
  assert.equal(explainProductionLivePayloadMismatch(items), null);

  let calls = 0;
  const live = await executeMemberImportLiveRpc({
    clubId: "00000000-0000-4000-8000-000000000101",
    items,
    runId: RUN_ID,
    authorizationAccepted: true,
    rpcClient: {
      rpc: async () => {
        calls += 1;
        return {
          data: {
            ok: false,
            code: "writes_disabled",
            message: "Database member import writes are disabled.",
          },
          error: null,
        };
      },
    },
  });
  assert.equal(calls, 1);
  assert.equal(live.persisted, false);
  assert.equal(isClosedDatabaseImportGate(live), true);

  const duplicate = prepareImportRowsForExecute(
    parsed.rows,
    [
      {
        id: 3,
        first_name: "Lara",
        last_name: "Izmislic",
        email: null,
        phone: null,
        date_of_birth: null,
        oib: null,
        external_code: "WIZ2-TEST-003",
      },
      {
        id: 4,
        first_name: "Niko",
        last_name: "Probic",
        email: null,
        phone: null,
        date_of_birth: null,
        oib: null,
        external_code: "WIZ2-TEST-004",
      },
    ],
    { rosterComplete: true }
  );
  assert.ok(duplicate.preflight.blockedRows.length >= 2);
  assert.ok(
    duplicate.preflight.blockedRows.every((block) => /exact match/i.test(block.reason))
  );

  const forged = built.map((row) => ({
    ...row,
    source: {
      Prezime: "Horvat",
      Ime: "Iva",
      Sifra: "WIZ2-TEST-005",
    },
  }));
  const forgedEnvelope = parseManualResolutionEnvelope(
    JSON.stringify({
      version: 1,
      rows: forged,
      decisions: { pairs: {}, clusters: {}, rows: {} },
      recommendations: {},
    })
  );
  if (forgedEnvelope.ok === false) throw new Error(forgedEnvelope.message);
  const forgedPlan = persistImportMembersBatch({
    clubId: "club",
    rows: forgedEnvelope.rows,
    mode: "live",
  });
  const forgedItems = forgedPlan.outcomes
    .filter((outcome) => outcome.payload != null)
    .map((outcome) => ({ rowNumber: outcome.rowNumber, payload: outcome.payload! }));
  assert.equal(isApprovedProductionLivePayload(forgedItems), false);
  assert.equal(explainProductionLivePayloadMismatch(forgedItems), "IDENTITY");
});
