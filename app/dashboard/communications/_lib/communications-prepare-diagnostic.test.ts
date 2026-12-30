import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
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

const actions = readFileSync(
  resolve("app/dashboard/communications/_lib/compose-actions.ts"),
  "utf8"
);
const prepare = actions.slice(
  actions.indexOf("export async function prepareCommunicationCampaignAction")
);
assert.match(prepare, /crypto\.randomUUID\(\)/);
assert.match(prepare, /serializePrepareDiagnostic/);
assert.match(prepare, /schemaMissing\(error\.message\) \? "schema_e3" : "save_failed"/);
assert.doesNotMatch(prepare, /code:\s*error\.message/);
assert.match(prepare, /message: error\.message/);
assert.doesNotMatch(prepare, /ok: false as const,\s*code:[^}]*correlationId/);
assert.match(prepare, /return \{ ok: false as const, code: "save_failed" \}/);

const workspace = readFileSync(
  resolve("app/dashboard/communications/_components/ComposeWorkspace.tsx"),
  "utf8"
);
assert.match(workspace, /setErrorCode\("code" in result \? result\.code : "save_failed"\)/);
assert.match(workspace, /saveCommunicationComposeAction/);

console.log("PASS prepare campaign diagnostic checks");
