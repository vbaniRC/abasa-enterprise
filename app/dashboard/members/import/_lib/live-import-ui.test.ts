import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createLiveRunId,
  decideLiveSubmit,
  interpretLiveImportResponse,
  presentReconciledImport,
} from "./live-import-ui";

const RUN = "550e8400-e29b-41d4-a716-446655440000";

describe("live import wizard interpretation", () => {
  it("accepts a valid persisted response", () => {
    const result = interpretLiveImportResponse({
      ok: true,
      persisted: true,
      message: "Atomic import_members_batch completed.",
      runId: RUN,
    });
    assert.equal(result.kind, "persisted");
    assert.equal(result.runId, RUN);
  });

  it("rejects missing authorisation", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "forbidden",
      message: "You do not have permission to import members for this club.",
    });
    assert.equal(result.kind, "rejected");
    assert.notEqual(result.kind, "persisted");
  });

  it("shows an expired authorization without a retry path", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "authorization_expired",
      message: "Member import authorization has expired. No members were inserted.",
      runId: RUN,
    });
    assert.equal(result.kind, "closed_gate");
    assert.match(result.message, /expired/);
    assert.doesNotMatch(result.message, /ABASA_|process\.env/);
    assert.notEqual(result.kind, "unknown");
  });

  it("keeps a closed write gate off the success screen", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "writes_disabled",
      message:
        "Production member import writes are disabled (IMPORT_PRODUCTION_WRITES_ENABLED=false). Live RPC was not called.",
      runId: RUN,
    });
    assert.equal(result.kind, "closed_gate");
    assert.equal(
      result.message,
      "Import is temporarily unavailable. Please try again later or contact your club administrator."
    );
    assert.doesNotMatch(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED/);
  });

  it("classifies a duplicate refusal code without treating it as a failure", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "duplicate",
      message:
        "An exact match already exists for this member. It was not imported again.",
      runId: RUN,
    });
    assert.equal(result.kind, "duplicate");
    assert.match(result.message, /not imported again/);
  });

  it("keeps a manual-decision refusal off the exact-match result", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      message:
        "Live import was refused because one or more rows still need a manual decision. No member was imported.",
      runId: RUN,
    });
    assert.equal(result.kind, "failed");
    assert.doesNotMatch(result.message, /exact match|not imported again/);
  });

  it("classifies an existing member as a duplicate", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      message: "Preflight found an exact match and refused the live import.",
      runId: RUN,
    });
    assert.equal(result.kind, "duplicate");
    assert.match(result.message, /not imported again/);
  });

  it("ignores a second click while a submission is in flight", () => {
    const decision = decideLiveSubmit({
      writesEnabled: true,
      inFlight: true,
      runId: RUN,
    });
    assert.deepEqual(decision, { action: "ignore" });
  });

  it("reuses the same run id for a repeated request", () => {
    const first = decideLiveSubmit({
      writesEnabled: true,
      inFlight: false,
      runId: null,
      createRunId: () => RUN,
    });
    assert.deepEqual(first, { action: "submit", runId: RUN });
    const retry = decideLiveSubmit({
      writesEnabled: true,
      inFlight: false,
      runId: first.action === "submit" ? first.runId : null,
      createRunId: () => {
        throw new Error("retry must not mint a new run id");
      },
    });
    assert.deepEqual(retry, { action: "submit", runId: RUN });
  });

  it("does not call the action when the write gate is closed", () => {
    const decision = decideLiveSubmit({
      writesEnabled: false,
      inFlight: false,
      runId: null,
      createRunId: () => {
        throw new Error("closed gate must not mint a run id");
      },
    });
    assert.deepEqual(decision, { action: "closed_gate" });
  });

  it("classifies a blocked database gate without success", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "blocked",
      message: "BLOCKED: the database import write gate is disabled.",
      runId: RUN,
    });
    assert.equal(result.kind, "closed_gate");
    assert.notEqual(result.kind, "persisted");
  });

  it("classifies a blocked owner as rejected", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "blocked",
      message: "BLOCKED: club owner authorization is required.",
      runId: RUN,
    });
    assert.equal(result.kind, "rejected");
  });

  it("classifies a blocked duplicate without success", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "blocked",
      message: "BLOCKED: exact match already exists for this member.",
      runId: RUN,
    });
    assert.equal(result.kind, "duplicate");
    assert.match(result.message, /not imported again/);
  });

  it("classifies another blocked response as a failure", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "blocked",
      message: "BLOCKED: the request was refused.",
      runId: RUN,
    });
    assert.equal(result.kind, "failed");
    assert.notEqual(result.kind, "persisted");
  });

  it("classifies an RPC failure without showing success", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "import_failed",
      message: "The import could not be completed. No members were inserted.",
      runId: RUN,
    });
    assert.equal(result.kind, "failed");
  });

  it("classifies a timeout or ambiguous body as unknown", () => {
    assert.equal(interpretLiveImportResponse(null, RUN).kind, "unknown");
    assert.equal(
      interpretLiveImportResponse({ ok: true, persisted: false, runId: RUN }).kind,
      "unknown"
    );
    assert.equal(
      interpretLiveImportResponse({
        ok: true,
        persisted: true,
        code: "in_progress",
        runId: RUN,
      }).kind,
      "unknown"
    );
    assert.equal(
      interpretLiveImportResponse({ ok: true, persisted: true }).kind,
      "unknown"
    );
  });

  it("explains a stopped import without naming the database flag", () => {
    const result = interpretLiveImportResponse({
      ok: false,
      persisted: false,
      code: "database_emergency_stop",
      message: "Member import is stopped by the database emergency stop.",
      runId: RUN,
    });
    assert.equal(result.kind, "closed_gate");
    assert.equal(
      result.message,
      "Import is temporarily unavailable. Please try again later or contact your club administrator."
    );
    assert.doesNotMatch(result.message, /emergency_stop|writes_enabled|SQL/i);
  });

  it("keeps the saved count from a committed result", () => {
    const result = interpretLiveImportResponse({
      ok: true,
      persisted: true,
      message: "The members in this plan were saved.",
      runId: RUN,
      importedCount: 2,
    });
    assert.equal(result.kind, "persisted");
    assert.equal(result.importedCount, 2);
  });

  it("keeps an unfinished status check available to read again", () => {
    for (const code of ["in_progress", "forbidden"]) {
      const result = presentReconciledImport({
        ok: false,
        settled: false,
        code,
        message: "Check this same import again.",
        runId: RUN,
      });
      assert.equal(result.kind, "unknown");
      assert.notEqual(result.kind, "failed");
    }
  });

  it("keeps a stored refusal as a finished result", () => {
    const stopped = presentReconciledImport({
      ok: false,
      settled: true,
      code: "database_emergency_stop",
      message: "Import is temporarily unavailable. Please try again later or contact your club administrator.",
      runId: RUN,
    });
    assert.equal(stopped.kind, "closed_gate");
    const failed = presentReconciledImport({
      ok: false,
      settled: true,
      code: "failed",
      message: "The import did not save members.",
      runId: RUN,
    });
    assert.equal(failed.kind, "failed");
  });

  it("mints one UUID for a first authorised submission", () => {
    const decision = decideLiveSubmit({
      writesEnabled: true,
      inFlight: false,
      runId: null,
      createRunId: createLiveRunId,
    });
    assert.equal(decision.action, "submit");
    if (decision.action === "submit") {
      assert.match(
        decision.runId,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
    }
  });
});
