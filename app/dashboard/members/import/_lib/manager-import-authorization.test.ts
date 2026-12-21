import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  livePlanMatchesReviewedPlan,
  MANAGER_LIVE_CONFIRMATION,
  reviewedPlanMatches,
} from "./manager-import-authorization";
import { parseImportFile } from "./parse";
import {
  memberImportWriteDatabaseUrl,
  PRODUCTION_LIVE_PROJECT_ID,
  PRODUCTION_SUPABASE_HOST,
  productionImportDeploymentAllowed,
} from "./production-live-authorization";

const FINGERPRINT = "a".repeat(64);

test("a reviewed plan matches only the same version-2 fingerprint", () => {
  assert.equal(
    reviewedPlanMatches({
      version: 2,
      fingerprint: FINGERPRINT,
      confirmationFingerprint: FINGERPRINT,
    }),
    true
  );
  assert.equal(
    reviewedPlanMatches({
      version: 2,
      fingerprint: FINGERPRINT,
      confirmationFingerprint: null,
    }),
    false
  );
  assert.equal(
    reviewedPlanMatches({
      version: 1,
      fingerprint: FINGERPRINT,
      confirmationFingerprint: FINGERPRINT,
    }),
    false
  );
  assert.equal(
    reviewedPlanMatches({
      version: 2,
      fingerprint: "b".repeat(64),
      confirmationFingerprint: FINGERPRINT,
    }),
    false
  );
});

test("a changed plan does not match the reviewed dry-run", () => {
  const reviewed = JSON.stringify({
    version: 2,
    mapping: { last_name: "Prezime" },
    corrections: [],
    confirmationFingerprint: null,
    rows: [{ rowNumber: 2 }],
    decisions: { pairs: {} },
    recommendations: {},
  });
  const live = reviewed.replace(
    '"confirmationFingerprint":null',
    `"confirmationFingerprint":"${FINGERPRINT}"`
  );
  assert.equal(
    livePlanMatchesReviewedPlan({
      reviewedJson: reviewed,
      liveJson: live,
      fingerprint: FINGERPRINT,
    }),
    true
  );
  const changed = live.replace('"rowNumber":2', '"rowNumber":3');
  assert.equal(
    livePlanMatchesReviewedPlan({
      reviewedJson: reviewed,
      liveJson: changed,
      fingerprint: FINGERPRINT,
    }),
    false
  );
});

test("production database imports require the production deployment", () => {
  const production = {
    vercelEnv: "production",
    vercelProjectId: PRODUCTION_LIVE_PROJECT_ID,
    supabaseUrl: `https://${PRODUCTION_SUPABASE_HOST}`,
    expiresAt: undefined,
  };
  assert.equal(productionImportDeploymentAllowed(production, true), true);
  assert.equal(productionImportDeploymentAllowed(production, false), false);
  assert.equal(
    productionImportDeploymentAllowed(
      { ...production, vercelEnv: "preview" },
      true
    ),
    false
  );
  assert.equal(
    productionImportDeploymentAllowed(
      {
        ...production,
        supabaseUrl: "https://example.supabase.co",
        vercelEnv: "preview",
      },
      false
    ),
    true
  );
});

test("the write client URL decides whether production checks apply", () => {
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_HOST}`,
  };
  assert.equal(
    memberImportWriteDatabaseUrl(env),
    env.NEXT_PUBLIC_SUPABASE_URL
  );
  assert.equal(
    productionImportDeploymentAllowed(
      {
        vercelEnv: "preview",
        vercelProjectId: PRODUCTION_LIVE_PROJECT_ID,
        supabaseUrl: memberImportWriteDatabaseUrl(env),
        expiresAt: undefined,
      },
      true
    ),
    false
  );
  assert.equal(memberImportWriteDatabaseUrl({}), undefined);
});

test("a repeated dry-run stores a plan without the previous fingerprint", () => {
  const wizard = readFileSync(
    "app/dashboard/members/import/_components/ImportWizard.tsx",
    "utf8"
  );
  const confirm = wizard.slice(
    wizard.indexOf("async function handleConfirm"),
    wizard.indexOf("function importRequestJson")
  );
  assert.match(confirm, /importRequestJson\(sanitized, null\)/);
});

test("a 500-row csv parses as text, including a formula-like cell", async () => {
  const lines = ["Prezime,Ime,Sifra"];
  lines.push("=1+1,Test,LOCAL19-F");
  for (let index = 0; index < 499; index += 1) {
    lines.push(`Row${index},Test,LOCAL19-${index}`);
  }
  const started = Date.now();
  const sheet = await parseImportFile(Buffer.from(lines.join("\n")), "roster.csv");
  const elapsed = Date.now() - started;
  assert.equal(sheet.rowCount, 500);
  assert.equal(sheet.rows[0]?.Prezime, "=1+1");
  assert.ok(elapsed < 5_000, `parse took ${elapsed}ms`);
  console.info(`PARSE_500_MS ${elapsed}`);
});

test("the manager migration stays closed and does not consult a grant", () => {
  const sql = readFileSync(
    "docs/migrations/members-import-1-9-manager-authorization.sql",
    "utf8"
  );
  assert.match(sql, /DO NOT APPLY/);
  assert.equal(/writes_enabled\s*=\s*true/i.test(sql), false);
  assert.equal(/emergency_stop\s*=\s*false/i.test(sql), false);
  assert.match(sql, /member_import_assert_manager_import_open/);
  assert.doesNotMatch(sql, /member_import_assert_club_import_open/);
  assert.doesNotMatch(sql, /member_import_one_member_guard/);
  assert.doesNotMatch(sql, /v_grant_state/);
  const fn = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.import_members_batch"));
  assert.match(fn, /v_import_allowed := \(not v_emergency\) and \(not v_writes_enabled\)/);
});

test("the ordinary live action does not use the legacy allowlist or a window", () => {
  const source = readFileSync(
    "app/dashboard/members/import/_lib/import-actions.ts",
    "utf8"
  );
  const live = source.slice(source.indexOf("export async function runMemberImportLive"));
  const next = live.indexOf("export async function", 1);
  const body = next === -1 ? live : live.slice(0, next);
  assert.equal(MANAGER_LIVE_CONFIRMATION, "CONFIRM LIVE IMPORT");
  assert.match(body, /MANAGER_LIVE_CONFIRMATION/);
  assert.match(body, /reviewedPlanMatches/);
  assert.match(body, /memberImportWriteDatabaseUrl\(process\.env\)/);
  assert.match(body, /mechanism: "manager_session"/);
  assert.doesNotMatch(body, /isApprovedProductionLivePayload/);
  assert.doesNotMatch(body, /resolveMemberImportLiveGate/);
  assert.doesNotMatch(body, /member_import_one_member_guard_status/);
  assert.doesNotMatch(body, /ABASA_PRODUCTION_LIVE_IMPORT_AUTHORIZED_AT/);
  assert.ok(body.indexOf("reviewedPlanMatches") < body.indexOf("executeMemberImportLiveRpc"));
});
