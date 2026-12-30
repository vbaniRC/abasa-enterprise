import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  buildPrepareExceptionDiagnostic,
  buildPrepareResultDiagnostic,
  buildPrepareRpcDiagnostic,
  classifyPrepareFailure,
  serializePrepareDiagnostic,
} from "./prepare-diagnostic";

const correlationId = "11111111-1111-4111-8111-111111111111";
const draftId = "2e3f98a5-deeb-4e70-99bd-10522705c9f9";

const denied = buildPrepareRpcDiagnostic({
  correlationId,
  draftId,
  sqlstate: "42501",
  message: "permission denied for table coaches",
});
assert.equal(denied.sqlstate, "42501");
assert.equal(denied.operation, "read_coach");
assert.equal(denied.draftId, draftId);

const duplicateMessage =
  'duplicate key value violates unique constraint "communication_recipients_campaign_email_uidx" Key (email_normalized)=(vesna@gkaura.com)';
assert.equal(classifyPrepareFailure(duplicateMessage), "unique_constraint");
const leaked = serializePrepareDiagnostic(
  buildPrepareRpcDiagnostic({
    correlationId,
    draftId,
    sqlstate: "23505",
    message: duplicateMessage,
  })
);
assert.match(leaked, /"sqlstate":"23505"/);
assert.match(leaked, /"operation":"unique_constraint"/);
assert.doesNotMatch(leaked, /vesna@gkaura\.com/);
assert.doesNotMatch(leaked, /duplicate key/);
assert.doesNotMatch(leaked, /service_role/);
assert.doesNotMatch(leaked, /Bearer /);

const rejected = buildPrepareResultDiagnostic({
  correlationId,
  draftId,
  code: "not_found",
});
assert.equal(rejected.event, "communications_prepare_rejected");
assert.equal(rejected.resultCode, "not_found");

const unmapped = buildPrepareResultDiagnostic({
  correlationId,
  draftId,
  code: "permission denied for table coaches",
});
assert.equal(unmapped.resultCode, "unmapped");

const badState = buildPrepareRpcDiagnostic({
  correlationId,
  draftId: "not-a-draft",
  sqlstate: "permission denied",
  message: "secret-token",
});
assert.equal(badState.sqlstate, null);
assert.equal(badState.draftId, null);
assert.equal(badState.operation, "rpc_error");
assert.doesNotMatch(serializePrepareDiagnostic(badState), /secret-token/);

const exceptionLog = serializePrepareDiagnostic(
  buildPrepareExceptionDiagnostic({
    correlationId,
    draftId,
    diagnostic: {
      sqlstate: "21000",
      frames: [
        {
          function: "private.communication_classify_email",
          line: 18,
          at: "SQL statement",
        },
        {
          function: "public.prepare_communication_campaign",
          line: 312,
          at: "SQL statement",
        },
        {
          function: "evil.leak",
          line: 1,
          at: "SQL statement",
          context: "vesna@gkaura.com",
        },
      ],
      table_name: "communication_recipients",
      constraint_name: "communication_recipients_diag_fail",
      context: "PL/pgSQL function with vesna@gkaura.com",
      message: "more than one row returned for vesna@gkaura.com",
    },
  })
);
assert.match(exceptionLog, /"sqlstate":"21000"/);
assert.match(exceptionLog, /"operation":"rpc_exception"/);
assert.match(exceptionLog, /private\.communication_classify_email/);
assert.match(exceptionLog, /public\.prepare_communication_campaign/);
assert.match(exceptionLog, /"correlationId":"11111111-1111-4111-8111-111111111111"/);
assert.doesNotMatch(exceptionLog, /vesna@gkaura\.com/);
assert.doesNotMatch(exceptionLog, /evil\.leak/);
assert.doesNotMatch(exceptionLog, /more than one row/);
assert.doesNotMatch(exceptionLog, /PL\/pgSQL function with/);

const actions = readFileSync(
  resolve("app/dashboard/communications/_lib/compose-actions.ts"),
  "utf8"
);
const prepare = actions.slice(
  actions.indexOf("export async function prepareCommunicationCampaignAction")
);
assert.match(prepare, /crypto\.randomUUID\(\)/);
assert.match(prepare, /serializePrepareDiagnostic/);
assert.match(prepare, /buildPrepareExceptionDiagnostic/);
assert.match(prepare, /schemaMissing\(error\.message\) \? "schema_e3" : "save_failed"/);
assert.doesNotMatch(prepare, /code:\s*error\.message/);
assert.match(prepare, /message: error\.message/);
assert.doesNotMatch(prepare, /ok: false as const,\s*code:[^}]*correlationId/);
assert.match(prepare, /diagnostic: result\.diagnostic/);
assert.doesNotMatch(prepare, /return \{[^}]*diagnostic/);
assert.match(prepare, /return \{ ok: false as const, code: "save_failed" \}/);

const migration = readFileSync(
  resolve(
    "supabase/migrations/20261230200000_communications_prepare_exception_diagnostic_v1.sql"
  ),
  "utf8"
);
assert.match(migration, /sanitize_prepare_exception_frames/);
assert.match(migration, /pg_exception_context/);
assert.match(migration, /returned_sqlstate/);
assert.match(
  migration,
  /grant execute on function private\.sanitize_prepare_exception_frames\(text\) to %I/
);
assert.match(
  migration,
  /alter function private\.sanitize_prepare_exception_frames\(text\) owner to %I/
);
assert.doesNotMatch(migration, /message_text/);
assert.match(migration, /PREPARED ONLY/);

const workspace = readFileSync(
  resolve("app/dashboard/communications/_components/ComposeWorkspace.tsx"),
  "utf8"
);
assert.match(workspace, /setErrorCode\("code" in result \? result\.code : "save_failed"\)/);
assert.match(workspace, /saveCommunicationComposeAction/);

console.log("PASS prepare campaign diagnostic checks");
