/**
 * Members Import 1.6 — atomic RPC / idempotency / gate source contracts (Agent 2).
 * Run: npx tsx --test app/dashboard/members/import/_lib/import-1-6-rpc.contract.test.ts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import {
  IMPORT_MEMBERS_BATCH_MAX_ROWS,
  invokeImportMembersBatchLive,
  persistImportMembersBatch,
} from "./persist-members";
import { IMPORT_PRODUCTION_WRITES_ENABLED } from "./types";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

const root = "app/dashboard/members/import";
const sqlPath = "docs/migrations/members-import-1-6-bulk-rpc-draft.sql";

describe("Import 1.6 draft SQL — atomic / claim-first / security", () => {
  const sql = read(sqlPath);

  it("is DO NOT APPLY and lives under docs/migrations (not supabase/migrations)", () => {
    assert.match(sql, /DO NOT APPLY/i);
    assert.match(sql, /docs\/migrations\/members-import-1-6-bulk-rpc-draft\.sql/);
    assert.doesNotMatch(sqlPath, /^supabase\/migrations\//);
  });

  it("supersedes 1.4 partial-success draft", () => {
    assert.match(sql, /Supersedes:.*members-import-1-4-bulk-rpc-draft/i);
    const legacy = read("docs/migrations/members-import-1-4-bulk-rpc-draft.sql");
    assert.match(legacy, /SUPERSEDED BY:.*members-import-1-6-bulk-rpc-draft/i);
  });

  it("uses claim-first pending insert under unique club_id+run_id", () => {
    assert.match(sql, /status text not null default 'pending'/);
    assert.match(sql, /member_import_runs_club_run_unique unique \(club_id, run_id\)/);
    assert.match(sql, /on conflict on constraint member_import_runs_club_run_unique do nothing/i);
    assert.match(sql, /'pending'/);
  });

  it("is ALL-OR-NOTHING (no per-row keep-success EXCEPTION pattern)", () => {
    assert.match(sql, /ALL-OR-NOTHING|all-or-nothing|Atomic inserts/i);
    // Must not swallow unique_violation per row and continue.
    assert.doesNotMatch(
      sql,
      /exception\s+when unique_violation then[\s\S]*continue;/i
    );
    assert.match(sql, /Atomic batch failed; no members inserted/);
  });

  it("server-recomputes fingerprint and rejects mismatch", () => {
    assert.match(sql, /extensions\.digest/);
    assert.match(sql, /fingerprint_mismatch/);
    assert.match(sql, /v_server_fp/);
    assert.match(sql, /p_payload_fingerprint/);
  });

  it("caps p_rows at 500", () => {
    assert.match(sql, /v_max_rows constant integer := 500/);
    assert.match(sql, /row_cap_exceeded/);
    assert.equal(IMPORT_MEMBERS_BATCH_MAX_ROWS, 500);
  });

  it("is SECURITY DEFINER with empty search_path and can_manage_club", () => {
    assert.match(sql, /security definer/i);
    assert.match(sql, /set search_path = ''/);
    assert.match(sql, /private\.can_manage_club\(\)/);
    assert.match(sql, /private\.current_profile_club_id\(\)/);
  });

  it("enables ledger RLS with zero policies and revokes anon/authenticated", () => {
    assert.match(
      sql,
      /alter table public\.member_import_runs enable row level security/i
    );
    assert.match(sql, /Intentionally no CREATE POLICY/i);
    assert.match(
      sql,
      /revoke all on table public\.member_import_runs from anon/i
    );
    assert.match(
      sql,
      /revoke all on table public\.member_import_runs from authenticated/i
    );
  });

  it("includes family_contact_email with separate column prerequisite note", () => {
    assert.match(sql, /family_contact_email/);
    assert.match(sql, /SEPARATE prerequisite|Agent 1/i);
  });

  it("documents members_email_key — insert email only when non-null", () => {
    assert.match(sql, /members_email_key/);
    assert.match(sql, /inserts email only when non-null/i);
  });

  it("enforces fail-closed database import enablement", () => {
    assert.match(sql, /private\.member_import_settings/);
    assert.match(sql, /writes_enabled boolean not null default false/);
    assert.match(sql, /private\.member_import_writes_enabled\(\)/);
    assert.match(sql, /writes_disabled/);
    assert.match(
      sql,
      /revoke all on table private\.member_import_settings from authenticated/i
    );
    assert.match(
      sql,
      /revoke all on function private\.member_import_writes_enabled\(\) from authenticated/i
    );
  });

  it("revokes anon EXECUTE on import_members_batch while granting authenticated and service_role", () => {
    assert.match(
      sql,
      /revoke all on function public\.import_members_batch\(uuid, jsonb, text\) from public;/i
    );
    assert.match(
      sql,
      /revoke execute on function public\.import_members_batch\(uuid, jsonb, text\) from anon;/i
    );
    assert.match(
      sql,
      /grant execute on function public\.import_members_batch\(uuid, jsonb, text\) to authenticated;/i
    );
    assert.match(
      sql,
      /grant execute on function public\.import_members_batch\(uuid, jsonb, text\) to service_role;/i
    );
    // Order: public revoke → anon revoke → authenticated grant → service_role grant
    const publicRevoke = sql.search(
      /revoke all on function public\.import_members_batch\(uuid, jsonb, text\) from public;/i
    );
    const anonRevoke = sql.search(
      /revoke execute on function public\.import_members_batch\(uuid, jsonb, text\) from anon;/i
    );
    const authGrant = sql.search(
      /grant execute on function public\.import_members_batch\(uuid, jsonb, text\) to authenticated;/i
    );
    const serviceGrant = sql.search(
      /grant execute on function public\.import_members_batch\(uuid, jsonb, text\) to service_role;/i
    );
    assert.ok(publicRevoke >= 0 && anonRevoke > publicRevoke);
    assert.ok(authGrant > anonRevoke && serviceGrant > authGrant);
  });

  it("lowercases email and family_contact_email on INSERT", () => {
    assert.match(
      sql,
      /v_email := lower\(nullif\(btrim\(coalesce\(v_elem->>'email'/
    );
    assert.match(
      sql,
      /v_family_contact_email := lower\(nullif\(/
    );
    assert.match(sql, /email_case_collision/);
    assert.match(sql, /lower\(existing\.email\) = v_email/);
  });

  it("recovers stale pending claims without re-insert", () => {
    assert.match(sql, /v_pending_stale_interval constant interval := interval '15 minutes'/);
    assert.match(sql, /stale_pending/);
  });
});

describe("Import 1.6 app gate + live path wiring", () => {
  it("keeps IMPORT_PRODUCTION_WRITES_ENABLED false", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
    const types = read(`${root}/_lib/types.ts`);
    assert.match(types, /export const IMPORT_PRODUCTION_WRITES_ENABLED = false/);
  });

  it("persist-members never calls createMember / Auth / service_role RPC while gated", () => {
    const persist = read(`${root}/_lib/persist-members.ts`);
    assert.doesNotMatch(persist, /createMember\s*\(/);
    assert.doesNotMatch(persist, /auth\.admin\./);
    assert.match(persist, /invokeImportMembersBatchLive/);
    assert.match(persist, /createMembersAuthClient/);
    assert.match(persist, /not bare service_role|not service_role/i);
  });

  it("invokeImportMembersBatchLive refuses RPC while gated", async () => {
    const result = await invokeImportMembersBatchLive({
      args: {
        p_run_id: "550e8400-e29b-41d4-a716-446655440000",
        p_rows: [],
        p_payload_fingerprint: "a".repeat(64),
      },
      rpcClient: {
        rpc: async () => {
          throw new Error("RPC must not be called while gated");
        },
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.persisted, false);
    assert.equal(result.code, "writes_disabled");
  });

  it("persistImportMembersBatch stays persisted=false while gated", () => {
    const plan = persistImportMembersBatch({
      clubId: "00000000-0000-4000-8000-000000000101",
      rows: [],
      mode: "live",
    });
    assert.equal(plan.persisted, false);
  });

  it("execute fail-closes if persisted flips true while gated", () => {
    const execute = read(`${root}/_lib/execute.ts`);
    assert.match(execute, /executeMemberImportLiveRpc/);
    assert.match(
      execute,
      /Refusing executeMemberImport result with persisted=true/
    );
    assert.match(execute, /import_members_batch is prepared but unreachable/);
  });

  it("import-actions live stub fails closed and documents user session", () => {
    const actions = read(`${root}/_lib/import-actions.ts`);
    assert.match(actions, /runMemberImportLive/);
    assert.match(actions, /isValidImportRunId/);
    assert.match(actions, /isClientRetry/);
    assert.match(actions, /planImportMemberLiveRetryItems/);
    assert.match(actions, /isPostImportCollisionBlockReason/);
    assert.match(actions, /isHardPreflightBlockReason/);
    assert.match(actions, /possible duplicate/i);
    assert.match(actions, /loadImportExistingMembers/);
    assert.match(actions, /preflight\.blockedRows\.length/);
    assert.match(actions, /findDuplicateImportRowNumbers/);
    assert.match(actions, /MAX_SELECTED_ROWS_JSON_CHARS/);
    // Client runId alone must not skip roster preflight.
    assert.match(
      actions,
      /Always run roster preflight[\s\S]*planImportMemberLiveRetryItems/
    );
    assert.match(actions, /createMembersAuthClient/);
    assert.match(actions, /writes_disabled/);
    assert.match(actions, /getDashboardAccess/);
    assert.match(actions, /NOT getMembersAdminClient|not service_role|NOT.*service_role/i);
  });

  it("SQLERRM hardening is a separate file and does not rewrite Migration B", () => {
    const draft = read(sqlPath);
    const hardening = read(
      "docs/migrations/members-import-1-7-sqlerrm-hardening.sql"
    );
    assert.match(draft, /'detail', SQLERRM/);
    assert.doesNotMatch(hardening, /'detail', SQLERRM/);
    assert.match(hardening, /unique_violation/);
    assert.match(hardening, /invalid_input/);
    assert.match(hardening, /import_failed/);
    assert.match(hardening, /private\.member_import_client_result/);
    assert.doesNotMatch(
      hardening,
      /grant execute on function public\.import_members_batch/i
    );
    assert.doesNotMatch(hardening, /alter table/i);
    assert.match(hardening, /security definer/i);
    assert.match(hardening, /set search_path = ''/);
    assert.match(hardening, /DO NOT APPLY AUTOMATICALLY/i);
  });

  it("idempotency documents server recompute helpers", () => {
    const idemp = read(`${root}/_lib/idempotency.ts`);
    assert.match(idemp, /recomputeImportBatchFingerprint/);
    assert.match(idemp, /toPostgresJsonbText/);
    assert.match(idemp, /IMPORT_MEMBERS_BATCH_MAX_ROWS = 500/);
    assert.match(idemp, /Canonical fingerprint rules/);
  });
});
