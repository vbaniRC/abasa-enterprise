/**
 * Local-only adapter for Members Import 1.8 persistence tests.
 *
 * Production server actions do not import this module. It refuses every
 * database name except the temporary local database, and it connects only
 * through the local Postgres socket. It does not read Supabase credentials
 * and it does not change the production host, project, or environment checks.
 */

import { spawnSync } from "node:child_process";

import { suggestColumnMapping } from "./column-mapping";
import { createImportRunId } from "./idempotency";
import {
  parseManualResolutionEnvelope,
  prepareResolvedMemberPayload,
} from "./manual-resolution";
import { parseImportFile } from "./parse";
import { buildImportRows } from "./pipeline";
import {
  buildImportMembersBatchRpcArgs,
  persistImportMembersBatch,
} from "./persist-members";
import { prepareImportRowsForExecute } from "./preflight-recheck";
import type { ExistingMemberCandidate } from "./duplicates";
import type { ColumnMapping, ImportRow } from "./types";

export const LOCAL_GENERAL_IMPORT_DATABASE = "abasa_import_1_8_live";
export const LOCAL_CLUB_AUTH_DATABASE = "abasa_import_1_8_auth";
export const LOCAL_CLUB_EXPIRY_DATABASE = "abasa_import_1_8_expiry";
export const LOCAL_ONE_MEMBER_DATABASE = "abasa_import_1_8_one_member";
export const LOCAL_MANAGER_IMPORT_DATABASE = "abasa_import_1_9_manager";
export const LOCAL_INCIDENT_IMPORT_DATABASE = "abasa_import_1_9_incident";

const LOCAL_IMPORT_DATABASES = new Set<string>([
  LOCAL_GENERAL_IMPORT_DATABASE,
  LOCAL_CLUB_AUTH_DATABASE,
  LOCAL_CLUB_EXPIRY_DATABASE,
  LOCAL_ONE_MEMBER_DATABASE,
  LOCAL_MANAGER_IMPORT_DATABASE,
  LOCAL_INCIDENT_IMPORT_DATABASE,
]);

const PRODUCTION_PROJECT_REF = "grvomwpejsgokxcandkr";
const CLUB_A = "11111111-1111-1111-1111-111111111111";
const CLUB_B = "22222222-2222-2222-2222-222222222222";

export type LocalImportActor = {
  userId: string;
  /** Club the caller claims. The database session club must match it. */
  requestedClubId: string;
};

export type LocalGeneralImportResult = {
  ok: boolean;
  persisted: boolean;
  rpcCalled: boolean;
  code: string;
  message: string;
  fingerprint: string | null;
  runId: string | null;
  eligibleCount: number;
  rpcResult: Record<string, unknown> | null;
};

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function assertLocalImportDatabase(database: string): void {
  if (!LOCAL_IMPORT_DATABASES.has(database)) {
    throw new Error(
      "Local import adapter refuses this database. Only the temporary local test database is allowed."
    );
  }
  if (database.includes(PRODUCTION_PROJECT_REF) || database.includes("supabase")) {
    throw new Error("Local import adapter refuses a production database name.");
  }
}

export function queryLocalImport(database: string, sql: string): string {
  return runLocalSql(database, sql);
}

function runLocalSql(database: string, sql: string): string {
  assertLocalImportDatabase(database);
  // SQL goes on stdin. A 500-row batch exceeds the single-argument limit of psql -c.
  const result = spawnSync(
    "sudo",
    [
      "-n",
      "-u",
      "postgres",
      "env",
      "-i",
      "PATH=/usr/bin:/bin",
      "PGHOST=/var/run/postgresql",
      "PGPORT=5432",
      "PGUSER=postgres",
      "psql",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-At",
      "-f",
      "-",
    ],
    { encoding: "utf8", input: sql }
  );
  if (result.error) {
    throw new Error(`Local psql could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `Local psql failed (${result.status}): ${(result.stderr || result.stdout).trim()}`
    );
  }
  return result.stdout.trim();
}

export function assertConnectedLocalDatabase(database: string): void {
  assertLocalImportDatabase(database);
  const line = runLocalSql(
    database,
    "select current_database() || '|' || (inet_server_addr() is null)::text || '|' || current_setting('listen_addresses');"
  );
  const [name, localSocket] = line.split("|");
  if (name !== database || localSocket !== "true") {
    throw new Error("Local import adapter is not connected to the local socket database.");
  }
  if (line.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error("Local import adapter saw the production project id.");
  }
}

function sessionIdentity(database: string, userId: string): {
  canManage: boolean;
  clubId: string | null;
} {
  const line = runLocalSql(
    database,
    `select private.can_manage_club()::text || E'\\t' || coalesce(private.current_profile_club_id()::text, '') from (select set_config('request.jwt.claim.sub', ${quoteLiteral(userId)}, true)) as session;`
  );
  const [canManage, clubId] = line.split("\t");
  return {
    canManage: canManage === "true",
    clubId: clubId ? clubId : null,
  };
}

export function loadLocalClubRoster(
  database: string,
  userId: string
): ExistingMemberCandidate[] {
  const json = runLocalSql(
    database,
    `select coalesce((select json_agg(json_build_object(
      'id', m.id,
      'first_name', m.first_name,
      'last_name', m.last_name,
      'email', m.email,
      'phone', m.phone,
      'date_of_birth', m.date_of_birth::text,
      'oib', m.oib,
      'external_code', m.external_code
    ))::text from public.members m where m.club_id = private.current_profile_club_id()), '[]') from (select set_config('request.jwt.claim.sub', ${quoteLiteral(userId)}, true)) as session;`
  );
  const rows = JSON.parse(json) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: Number(row.id),
    first_name: String(row.first_name ?? ""),
    last_name: String(row.last_name ?? ""),
    email: row.email == null ? null : String(row.email),
    phone: row.phone == null ? null : String(row.phone),
    date_of_birth: row.date_of_birth == null ? null : String(row.date_of_birth),
    oib: row.oib == null ? null : String(row.oib),
    external_code: row.external_code == null ? null : String(row.external_code),
    matchReasons: [],
  }));
}

function envelopeJson(rows: ImportRow[], mapping: ColumnMapping, confirmation: string | null) {
  return JSON.stringify({
    version: 2,
    mapping,
    corrections: [],
    confirmationFingerprint: confirmation,
    rows,
    decisions: { pairs: {}, clusters: {}, rows: {} },
    recommendations: {},
  });
}

export async function planLocalGeneralImport(params: {
  database: string;
  file: Buffer;
  filename: string;
  actor: LocalImportActor;
  confirmationFingerprint?: string | null;
}) {
  assertConnectedLocalDatabase(params.database);
  const identity = sessionIdentity(params.database, params.actor.userId);
  if (!identity.canManage || identity.clubId == null) {
    return {
      fingerprint: null,
      rows: [],
      eligibleCount: 0,
      blockedCount: 0,
      payloads: null,
      clubId: identity.clubId ?? "",
    };
  }
  if (identity.clubId !== params.actor.requestedClubId) {
    return {
      fingerprint: null,
      rows: [],
      eligibleCount: 0,
      blockedCount: 0,
      payloads: null,
      clubId: identity.clubId,
    };
  }
  if (identity.clubId !== CLUB_A && identity.clubId !== CLUB_B) {
    throw new Error("Local import adapter saw an unexpected club id.");
  }

  const sheet = await parseImportFile(params.file, params.filename);
  const mapping = suggestColumnMapping(sheet.headers);
  const roster = loadLocalClubRoster(params.database, params.actor.userId);
  const built = buildImportRows(sheet, mapping, roster);
  const parsed = parseManualResolutionEnvelope(
    envelopeJson(built, mapping, params.confirmationFingerprint ?? null)
  );
  if (parsed.ok === false) {
    throw new Error(parsed.message);
  }
  const resolved = prepareResolvedMemberPayload({
    rows: parsed.rows,
    decisions: { pairs: {}, clusters: {}, rows: {} },
    existingMembers: roster,
    recommendations: {},
  });
  const prepared = prepareImportRowsForExecute(resolved.rows, roster, {
    rosterComplete: true,
  });
  const plan = persistImportMembersBatch({
    clubId: identity.clubId,
    rows: prepared.rows,
    mode: "live",
  });
  const items = plan.outcomes
    .filter((outcome) => outcome.payload != null)
    .map((outcome) => ({
      rowNumber: outcome.rowNumber,
      payload: outcome.payload!,
    }));
  return {
    fingerprint: parsed.fingerprint,
    rows: prepared.rows,
    eligibleCount: items.length,
    blockedCount: prepared.preflight.blockedRows.length,
    payloads:
      items.length === 0
        ? null
        : buildImportMembersBatchRpcArgs({
            runId: createImportRunId(),
            clubId: identity.clubId,
            items,
          }),
    clubId: identity.clubId,
  };
}

export function callLocalImportRpc(params: {
  database: string;
  userId: string;
  args: {
    p_run_id: string;
    p_rows: unknown;
    p_payload_fingerprint: string;
  };
  /** authenticated is the user-session path. service_role must be rejected. */
  jwtRole?: "authenticated" | "service_role";
  /** Omit the user id. The RPC must refuse before inserting. */
  anonymous?: boolean;
}): Record<string, unknown> {
  assertConnectedLocalDatabase(params.database);
  const role = params.jwtRole ?? "authenticated";
  const session = params.anonymous
    ? "select 1"
    : `select set_config('request.jwt.claim.sub', ${quoteLiteral(params.userId)}, true), set_config('request.jwt.claim.role', ${quoteLiteral(role)}, true)`;
  const sql = `select public.import_members_batch(${quoteLiteral(params.args.p_run_id)}::uuid, ${quoteLiteral(JSON.stringify(params.args.p_rows))}::jsonb, ${quoteLiteral(params.args.p_payload_fingerprint)})::text from (${session}) as session;`;
  return JSON.parse(runLocalSql(params.database, sql)) as Record<string, unknown>;
}

export function setLocalClubImportGrant(
  database: string,
  clubId: string,
  enabled: boolean
): void {
  assertConnectedLocalDatabase(database);
  runLocalSql(
    database,
    `insert into private.member_import_club_grants (club_id, enabled, updated_at, updated_note)
     values (${quoteLiteral(clubId)}::uuid, ${enabled ? "true" : "false"}, now(), 'local 1.8 club grant')
     on conflict (club_id) do update
     set enabled = excluded.enabled, updated_at = now(), updated_note = excluded.updated_note;`
  );
}

export function setLocalImportEmergencyStop(database: string, stopped: boolean): void {
  assertConnectedLocalDatabase(database);
  runLocalSql(
    database,
    `update private.member_import_settings
     set emergency_stop = ${stopped ? "true" : "false"}, updated_at = now(), updated_note = 'local 1.8 emergency'
     where id;`
  );
}

export function setLocalImportGate(database: string, enabled: boolean): void {
  assertConnectedLocalDatabase(database);
  runLocalSql(
    database,
    `update private.member_import_settings set writes_enabled = ${enabled ? "true" : "false"}, updated_at = now(), updated_note = ${quoteLiteral(enabled ? "local 1.8 test open" : "local 1.8 test closed")} where id;`
  );
}

export function readLocalImportGate(database: string): boolean {
  assertConnectedLocalDatabase(database);
  return runLocalSql(database, "select writes_enabled::text from private.member_import_settings;") === "true";
}

export async function executeLocalGeneralImport(params: {
  database: string;
  file: Buffer;
  filename: string;
  actor: LocalImportActor;
  confirmationFingerprint: string | null;
  runId?: string;
}): Promise<LocalGeneralImportResult> {
  const identity = sessionIdentity(params.database, params.actor.userId);
  if (!identity.canManage || identity.clubId == null) {
    return {
      ok: false,
      persisted: false,
      rpcCalled: false,
      code: "forbidden",
      message: "This local actor cannot manage the club.",
      fingerprint: null,
      runId: null,
      eligibleCount: 0,
      rpcResult: null,
    };
  }
  if (identity.clubId !== params.actor.requestedClubId) {
    return {
      ok: false,
      persisted: false,
      rpcCalled: false,
      code: "unauthorized_club",
      message: "The requested club does not match the actor's club.",
      fingerprint: null,
      runId: null,
      eligibleCount: 0,
      rpcResult: null,
    };
  }

  const planned = await planLocalGeneralImport(params);
  if (planned.blockedCount > 0 || planned.payloads == null) {
    return {
      ok: false,
      persisted: false,
      rpcCalled: false,
      code: planned.blockedCount > 0 ? "duplicate_blocked" : "nothing_to_import",
      message:
        planned.blockedCount > 0
          ? "One or more rows still need a manual decision."
          : "No eligible rows to import.",
      fingerprint: planned.fingerprint,
      runId: null,
      eligibleCount: planned.eligibleCount,
      rpcResult: null,
    };
  }
  if (
    planned.fingerprint == null ||
    params.confirmationFingerprint !== planned.fingerprint
  ) {
    return {
      ok: false,
      persisted: false,
      rpcCalled: false,
      code: "stale_plan",
      message: "Review this import again before running it.",
      fingerprint: planned.fingerprint,
      runId: null,
      eligibleCount: planned.eligibleCount,
      rpcResult: null,
    };
  }

  const runId = params.runId ?? planned.payloads.p_run_id;
  const args = {
    ...planned.payloads,
    p_run_id: runId,
  };
  const rpcResult = callLocalImportRpc({
    database: params.database,
    userId: params.actor.userId,
    args,
  });
  const persisted = rpcResult.ok === true && rpcResult.code === "completed";
  return {
    ok: rpcResult.ok === true,
    persisted,
    rpcCalled: true,
    code: String(rpcResult.code ?? "unknown"),
    message: String(rpcResult.message ?? ""),
    fingerprint: planned.fingerprint,
    runId,
    eligibleCount: planned.eligibleCount,
    rpcResult,
  };
}
