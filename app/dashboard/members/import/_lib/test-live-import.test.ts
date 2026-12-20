/**
 * Run: npx --yes tsx --test app/dashboard/members/import/_lib/test-live-import.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { IMPORT_PRODUCTION_WRITES_ENABLED } from "./types";
import {
  blockTestLiveImportResult,
  evaluateTestLiveImportRequest,
  isAuxiliaryTestLiveImportContext,
  isTestOnlyApplicationGateEnabled,
  readTestOnlyLiveImportExpiresAt,
  readTestOnlyLiveImportOptIn,
  TEST_LIVE_IMPORT_CONFIRMATION,
  TEST_LIVE_IMPORT_MAX_WINDOW_MS,
} from "./test-live-import";

const SERVER_NOW = new Date("2026-12-19T16:00:00.000Z");
const VALID_EXPIRES_AT = "2026-12-19T16:20:00.000Z";

function applicationGate(
  env: Parameters<typeof isTestOnlyApplicationGateEnabled>[0],
  now: Date = SERVER_NOW
) {
  return isTestOnlyApplicationGateEnabled(env, now);
}

const ready = {
  testEnvironment: true,
  canManageClub: true,
  isOwner: true,
  role: "coach",
  applicationWritesEnabled: true,
  databaseWritesEnabled: true as const,
  confirmation: TEST_LIVE_IMPORT_CONFIRMATION,
};

describe("test-only live import gate", () => {
  it("keeps the application write gate disabled", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  });

  it("recognizes only the auxiliary test deployment", () => {
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl: "abasa-enterprise-libv.vercel.app",
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      }),
      true
    );
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl: "a-basa.com",
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      }),
      false
    );
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl: "abasa-enterprise-libv.vercel.app",
        supabaseUrl: "https://fictional-other-project.supabase.co",
      }),
      false
    );
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl: undefined,
        supabaseUrl: undefined,
      }),
      false
    );
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl:
          "abasa-enterprise-libv-ox1n4syzt-robert-crevatinis-projects.vercel.app",
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      }),
      false
    );
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl: "abasa-enterprise.vercel.app",
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      }),
      false
    );
    assert.equal(
      isAuxiliaryTestLiveImportContext({
        vercelProjectProductionUrl: "arbitrary.vercel.app",
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      }),
      false
    );
  });

  it("uses the project production domain rather than the request host", () => {
    const root = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(join(root, "test-live-import.ts"), "utf8");
    const page = readFileSync(join(root, "../page.tsx"), "utf8");
    const actions = readFileSync(join(root, "import-actions.ts"), "utf8");
    assert.match(source, /vercelProjectProductionUrl !== AUXILIARY_TEST_VERCEL_HOST/);
    assert.match(source, /env\["VERCEL_PROJECT_PRODUCTION_URL"\]/);
    assert.match(source, /env\["VERCEL_PROJECT_ID"\]/);
    assert.match(source, /env\["VERCEL_ENV"\]/);
    assert.match(source, /vercelEnv !== "production"/);
    assert.doesNotMatch(source, /VERCEL_URL|headers\(|\*\.vercel\.app/);
    assert.match(page, /readTestLiveImportServerEnv\(process\.env\)/);
    assert.match(actions, /readTestLiveImportServerEnv\(process\.env\)/);
    assert.doesNotMatch(page, /VERCEL_URL/);
    const testLiveFn = actions.slice(
      actions.indexOf("export async function runMemberImportTestLive")
    );
    assert.doesNotMatch(testLiveFn, /headers\(\)/);
  });

  it("blocks a live request when any safeguard is missing", () => {
    const cases = [
      { ...ready, testEnvironment: false, reason: "not_test_environment" },
      { ...ready, canManageClub: false, isOwner: false, role: "admin", reason: "not_owner" },
      { ...ready, confirmation: "", reason: "confirmation_missing" },
      { ...ready, confirmation: "yes", reason: "confirmation_missing" },
      { ...ready, applicationWritesEnabled: false, reason: "application_gate_disabled" },
      { ...ready, databaseWritesEnabled: false as const, reason: "database_gate_disabled" },
    ];
    for (const item of cases) {
      const decision = evaluateTestLiveImportRequest(item);
      assert.equal(decision.allowed, false);
      if (!decision.allowed) {
        assert.equal(decision.code, "blocked");
        assert.equal(decision.reason, item.reason);
        assert.match(decision.message, /^BLOCKED:/);
      }
    }
  });

  it("allows the request only when every supplied safeguard passes", () => {
    assert.deepEqual(evaluateTestLiveImportRequest(ready), { allowed: true });
    assert.deepEqual(
      evaluateTestLiveImportRequest({
        ...ready,
        isOwner: false,
        role: "owner",
      }),
      { allowed: true }
    );
  });

  it("does not turn a disabled database gate into a successful result", () => {
    const decision = blockTestLiveImportResult({
      ok: false,
      persisted: false,
      code: "writes_disabled",
      message: "Database member import writes are disabled.",
    });
    assert.equal(decision.allowed, false);
    if (!decision.allowed) {
      assert.equal(decision.reason, "database_gate_disabled");
    }
  });

  it("refuses production, a missing opt-in, and the wrong project", () => {
    const auxiliary = {
      vercelEnv: "production",
      vercelProjectProductionUrl: "abasa-enterprise-libv.vercel.app",
      supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      vercelProjectId: "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C",
      testLiveImportExpiresAt: VALID_EXPIRES_AT,
    };
    assert.equal(
      applicationGate({
        ...auxiliary,
        testLiveImportOptIn: undefined,
      }),
      false
    );
    assert.equal(
      applicationGate({
        ...auxiliary,
        testLiveImportOptIn: "",
      }),
      false
    );
    assert.equal(
      applicationGate({
        ...auxiliary,
        vercelProjectId: undefined,
        testLiveImportOptIn: "1",
      }),
      false
    );
    assert.equal(
      applicationGate({
        vercelEnv: "production",
        vercelProjectProductionUrl: "a-basa.com",
        supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
        vercelProjectId: "prj_VPuVrAsGtUJHM5b25eejXbtJAvDY",
        testLiveImportOptIn: "1",
        testLiveImportExpiresAt: VALID_EXPIRES_AT,
      }),
      false
    );
    assert.equal(
      applicationGate({
        ...auxiliary,
        vercelProjectId: "prj_VPuVrAsGtUJHM5b25eejXbtJAvDY",
        testLiveImportOptIn: "1",
      }),
      false
    );
    assert.equal(
      applicationGate({
        vercelEnv: "production",
        vercelProjectProductionUrl: "abasa-enterprise-libv.vercel.app",
        supabaseUrl: "https://fictional-other-project.supabase.co",
        vercelProjectId: "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C",
        testLiveImportOptIn: "1",
        testLiveImportExpiresAt: VALID_EXPIRES_AT,
      }),
      false
    );
    assert.equal(
      applicationGate({
        ...auxiliary,
        testLiveImportOptIn: "1",
      }),
      true
    );
    assert.equal(readTestOnlyLiveImportOptIn({}), undefined);
    assert.equal(
      readTestOnlyLiveImportOptIn({ ABASA_TEST_LIVE_IMPORT: "1" }),
      "1"
    );
  });

  it("rejects preview, development, custom, and missing Vercel environments", () => {
    const enabled = {
      vercelEnv: "production",
      vercelProjectProductionUrl: "abasa-enterprise-libv.vercel.app",
      supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      vercelProjectId: "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C",
      testLiveImportOptIn: "1",
      testLiveImportExpiresAt: VALID_EXPIRES_AT,
    };
    for (const vercelEnv of [
      "preview",
      "development",
      "staging",
      "Production",
      "",
      undefined,
    ]) {
      assert.equal(
        applicationGate({ ...enabled, vercelEnv }),
        false
      );
    }
    assert.equal(applicationGate(enabled), true);
    assert.equal(
      applicationGate({
        ...enabled,
        vercelEnv: "production",
        testLiveImportOptIn: undefined,
      }),
      false
    );
  });

  it("enforces a 30 minute absolute UTC expiration", () => {
    const open = {
      vercelEnv: "production",
      vercelProjectProductionUrl: "abasa-enterprise-libv.vercel.app",
      supabaseUrl: "https://ijyajlyxwdqmmyghsyrb.supabase.co",
      vercelProjectId: "prj_YHlQVAyuqcpF7d5ydSkbm3IhLl8C",
      testLiveImportOptIn: "1",
      testLiveImportExpiresAt: VALID_EXPIRES_AT,
    };
    assert.equal(applicationGate(open, SERVER_NOW), true);
    assert.equal(
      applicationGate(open, new Date("2026-12-19T16:20:00.000Z")),
      false
    );
    assert.equal(
      applicationGate(open, new Date("2026-12-19T16:20:00.001Z")),
      false
    );
    assert.equal(
      applicationGate({ ...open, testLiveImportExpiresAt: undefined }),
      false
    );
    assert.equal(
      applicationGate({ ...open, testLiveImportExpiresAt: "" }),
      false
    );
    for (const testLiveImportExpiresAt of [
      "2026-12-19T16:20:00",
      "2026-12-19T16:20:00+00:00",
      "2026-12-19T17:20:00+01:00",
      "2026-12-19",
      "2026-12-19T16:20:00z",
      "2026-12-19 16:20:00Z",
      "2026-02-31T16:20:00.000Z",
      "2026-12-19T16:20:00.0000Z",
      " 2026-12-19T16:20:00.000Z",
      "not-a-date",
    ]) {
      assert.equal(
        applicationGate({ ...open, testLiveImportExpiresAt }),
        false
      );
    }
    assert.equal(
      applicationGate(
        { ...open, testLiveImportExpiresAt: "2026-12-19T16:30:00.000Z" },
        SERVER_NOW
      ),
      true
    );
    assert.equal(
      applicationGate(
        { ...open, testLiveImportExpiresAt: "2026-12-19T16:30:00.001Z" },
        SERVER_NOW
      ),
      false
    );
    const later = new Date("2026-12-19T16:25:00.000Z");
    assert.equal(applicationGate(open, later), false);
    assert.equal(
      applicationGate(
        { ...open, testLiveImportExpiresAt: "2026-12-19T16:40:00.000Z" },
        later
      ),
      true
    );
    assert.equal(readTestOnlyLiveImportExpiresAt({}), undefined);
    assert.equal(
      readTestOnlyLiveImportExpiresAt({
        ABASA_TEST_LIVE_IMPORT_EXPIRES_AT: VALID_EXPIRES_AT,
      }),
      VALID_EXPIRES_AT
    );
  });

  it("keeps the server action off the dry-run path", () => {
    const root = dirname(fileURLToPath(import.meta.url));
    const actions = readFileSync(join(root, "import-actions.ts"), "utf8");
    const fn = actions.slice(actions.indexOf("export async function runMemberImportTestLive"));
    assert.match(fn, /code: "blocked"/);
    assert.doesNotMatch(fn, /runMemberImportDryRun/);
    assert.doesNotMatch(fn, /runMemberImportLive\(/);
    assert.match(
      fn,
      /export async function runMemberImportTestLive\(\s*selectedRowsJson: string,\s*confirmation: string \| null,\s*runId\?: string \| null/
    );
    assert.doesNotMatch(fn, /expiresAt|EXPIRES_AT/);
    assert.match(fn, /isTestOnlyApplicationGateEnabled/);
    assert.match(fn, /performMemberImportLive/);
    assert.match(fn, /live\.code === "duplicate"/);
    assert.match(fn, /return live;/);
    assert.match(fn, /"auxiliary_test"/);
    const invokeAt = actions.indexOf("async function invokeAuxiliaryTestMemberImportRpc");
    const rpcAt = actions.indexOf("params.rpcClient.rpc", invokeAt);
    const gateAt = actions.indexOf("isTestOnlyApplicationGateEnabled", invokeAt);
    assert.ok(invokeAt >= 0 && gateAt > invokeAt && rpcAt > gateAt);
    assert.match(actions, /isProductionLiveAuthorizationActive/);
    assert.match(actions, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
    assert.match(
      actions,
      /databaseWritesEnabled: testGateEnabled \? "enforced_by_rpc" : false/
    );
    assert.doesNotMatch(actions, /NEXT_PUBLIC_ABASA_TEST_LIVE_IMPORT/);
    const gateSource = readFileSync(join(root, "test-live-import.ts"), "utf8");
    assert.match(gateSource, /ABASA_TEST_LIVE_IMPORT_EXPIRES_AT/);
    assert.match(gateSource, /TEST_LIVE_IMPORT_MAX_WINDOW_MS/);
    assert.equal(TEST_LIVE_IMPORT_MAX_WINDOW_MS, 30 * 60 * 1000);
    const wizard = readFileSync(
      join(root, "../_components/ImportWizard.tsx"),
      "utf8"
    );
    assert.match(wizard, /runMemberImportDryRun/);
    assert.match(wizard, /runMemberImportTestLive/);
    const confirm = readFileSync(
      join(root, "../_components/ImportConfirmStep.tsx"),
      "utf8"
    );
    assert.match(confirm, /Live import \(unavailable\)/);
    assert.match(confirm, /testLiveWritesEnabled = false/);
    assert.match(confirm, /!testLiveWritesEnabled/);
    assert.doesNotMatch(confirm, /ABASA_TEST_LIVE_IMPORT/);
    assert.doesNotMatch(wizard, /ABASA_TEST_LIVE_IMPORT/);
    assert.doesNotMatch(confirm, /EXPIRES_AT/);
    assert.doesNotMatch(wizard, /EXPIRES_AT/);
    assert.doesNotMatch(confirm, /onLiveImport/);
  });

  it("blocks a failed preflight instead of reporting a dry-run success", () => {
    const decision = blockTestLiveImportResult({
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      message: "Preflight blocked one or more rows; refusing live import.",
    });
    assert.equal(decision.allowed, false);
    if (!decision.allowed) {
      assert.equal(decision.code, "blocked");
      assert.match(decision.message, /^BLOCKED:/);
    }
  });
});
