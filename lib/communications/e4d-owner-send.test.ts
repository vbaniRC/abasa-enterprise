import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  E4D_TEST_CAMPAIGN_ID,
  E4D_TEST_CLUB_ID,
  E4D_TEST_JOB_ID,
  E4D_TEST_MESSAGE_ID,
  E4D_TEST_RECIPIENT,
} from "./e4d-controlled-test";
import {
  classifyE4DOwnerDelivery,
  runE4DOwnerSend,
  type E4DOwnerJobState,
  type E4DOwnerMessageState,
  type E4DOwnerSendDeps,
} from "./e4d-owner-send";
import {
  COMMUNICATIONS_SENDING_ENABLED,
  E4D_CONTROLLED_ACTIVATION_ENABLED,
  isCommunicationsSendingEnabled,
} from "./sending-gate";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`PASS ${label}`);
    });
}

function queuedJob(): E4DOwnerJobState {
  return {
    jobId: E4D_TEST_JOB_ID,
    campaignId: E4D_TEST_CAMPAIGN_ID,
    messageId: E4D_TEST_MESSAGE_ID,
    status: "queued",
    attemptCount: 0,
    providerOutcomeUnknown: false,
    recipientEmail: E4D_TEST_RECIPIENT,
  };
}

function queuedMessage(): E4DOwnerMessageState {
  return {
    messageId: E4D_TEST_MESSAGE_ID,
    campaignId: E4D_TEST_CAMPAIGN_ID,
    status: "queued",
    recipientEmail: E4D_TEST_RECIPIENT,
    providerMessageId: null,
    deliveredEvent: false,
    failedEvent: false,
  };
}

function deps(overrides: Partial<E4DOwnerSendDeps> = {}): E4DOwnerSendDeps & {
  calls: string[];
} {
  const calls: string[] = [];
  let job = queuedJob();
  let message = queuedMessage();
  const base: E4DOwnerSendDeps & { calls: string[] } = {
    calls,
    isOwner: true,
    clubId: E4D_TEST_CLUB_ID,
    async readJob() {
      calls.push("readJob");
      return job;
    },
    async readMessage() {
      calls.push("readMessage");
      return message;
    },
    async openGates() {
      calls.push("openGates");
      return true;
    },
    async closeGates() {
      calls.push("closeGates");
      return true;
    },
    async invokeWorkerOnce() {
      calls.push("invokeWorkerOnce");
      job = { ...job, status: "submitted", attemptCount: 1 };
      message = {
        ...message,
        status: "sent",
        providerMessageId: "provider-1",
      };
      return {
        ok: true,
        jobId: E4D_TEST_JOB_ID,
        providerMessageId: "provider-1",
        providerAccepted: true,
        deliveryProven: false,
        status: "submitted",
      };
    },
    async waitForDelivery() {
      calls.push("waitForDelivery");
      return message;
    },
  };
  return { ...base, ...overrides, calls };
}

async function main() {
  await pass("owner send stays limited to the authorised owner, club, campaign, and job", async () => {
    const denied = deps({ isOwner: false });
    const deniedResult = await runE4DOwnerSend(denied);
    assert.equal(deniedResult.outcome, "blocked");
    assert.equal(deniedResult.code, "forbidden");
    assert.equal(denied.calls.includes("invokeWorkerOnce"), false);
    assert.equal(denied.calls.includes("openGates"), false);

    const wrongClub = deps({ clubId: "00000000-0000-4000-8000-000000000000" });
    const clubResult = await runE4DOwnerSend(wrongClub);
    assert.equal(clubResult.outcome, "blocked");
    assert.equal(wrongClub.calls.includes("invokeWorkerOnce"), false);

    const wrongJob = deps({
      async readJob() {
        return { ...queuedJob(), jobId: "11111111-1111-4111-8111-111111111111" };
      },
    });
    const jobResult = await runE4DOwnerSend(wrongJob);
    assert.equal(jobResult.outcome, "blocked");
    assert.equal(jobResult.code, "not_authorised");
    assert.equal(wrongJob.calls.includes("invokeWorkerOnce"), false);
  });

  await pass("one owner click invokes the worker once and reports acceptance separately from delivery", async () => {
    const run = deps();
    const result = await runE4DOwnerSend(run);
    assert.equal(result.outcome, "accepted");
    assert.equal(result.providerAccepted, true);
    assert.equal(result.deliveryProven, false);
    assert.equal(run.calls.filter((item) => item === "invokeWorkerOnce").length, 1);
    assert.equal(run.calls.includes("openGates"), true);
    assert.equal(run.calls.at(-2) === "closeGates" || run.calls.includes("closeGates"), true);
    assert.ok(run.calls.lastIndexOf("closeGates") > run.calls.indexOf("invokeWorkerOnce"));
  });

  await pass("delivery is reported only after a delivered status or webhook event", async () => {
    const accepted = classifyE4DOwnerDelivery({
      ...queuedMessage(),
      status: "sent",
      providerMessageId: "provider-1",
    });
    assert.equal(accepted?.outcome, "accepted");
    assert.equal(accepted?.deliveryProven, false);

    const bounced = classifyE4DOwnerDelivery({
      ...queuedMessage(),
      status: "bounced",
      providerMessageId: "provider-1",
      failedEvent: true,
    });
    assert.equal(bounced?.outcome, "blocked");
    assert.equal(bounced?.deliveryProven, false);

    const delivered = deps({
      async waitForDelivery() {
        return {
          ...queuedMessage(),
          status: "delivered",
          providerMessageId: "provider-1",
          deliveredEvent: true,
        };
      },
    });
    const result = await runE4DOwnerSend(delivered);
    assert.equal(result.outcome, "delivered");
    assert.equal(result.deliveryProven, true);
  });

  await pass("closed gates, duplicate attempts, and unknown outcomes do not retry", async () => {
    const closed = deps({
      async invokeWorkerOnce() {
        closed.calls.push("invokeWorkerOnce");
        return { ok: true, skipped: true, code: "sending_disabled" };
      },
    });
    const closedResult = await runE4DOwnerSend(closed);
    assert.equal(closedResult.outcome, "blocked");
    assert.equal(closedResult.code, "sending_disabled");
    assert.equal(closed.calls.filter((item) => item === "invokeWorkerOnce").length, 1);
    assert.equal(closed.calls.includes("closeGates"), true);

    const duplicate = deps({
      async readJob() {
        return { ...queuedJob(), status: "submitted", attemptCount: 1 };
      },
    });
    const duplicateResult = await runE4DOwnerSend(duplicate);
    assert.equal(duplicateResult.outcome, "blocked");
    assert.equal(duplicateResult.code, "already_attempted");
    assert.equal(duplicate.calls.includes("invokeWorkerOnce"), false);
    assert.equal(duplicate.calls.includes("openGates"), false);

    const unknown = deps({
      async invokeWorkerOnce() {
        unknown.calls.push("invokeWorkerOnce");
        return { ok: false, code: "reconcile" };
      },
    });
    const unknownResult = await runE4DOwnerSend(unknown);
    assert.equal(unknownResult.outcome, "outcome_unknown");
    assert.equal(unknown.calls.filter((item) => item === "invokeWorkerOnce").length, 1);
    assert.equal(unknown.calls.includes("closeGates"), true);

    const timeout = deps({
      async invokeWorkerOnce() {
        timeout.calls.push("invokeWorkerOnce");
        throw new Error("timeout");
      },
    });
    const timeoutResult = await runE4DOwnerSend(timeout);
    assert.equal(timeoutResult.outcome, "outcome_unknown");
    assert.equal(timeout.calls.filter((item) => item === "invokeWorkerOnce").length, 1);
    assert.equal(timeout.calls.includes("closeGates"), true);

    const reconciled = deps({
      async invokeWorkerOnce() {
        reconciled.calls.push("invokeWorkerOnce");
        return { ok: false, code: "wrong_recipient" };
      },
      async readJob() {
        if (reconciled.calls.includes("invokeWorkerOnce")) {
          return { ...queuedJob(), status: "reconcile", attemptCount: 1, providerOutcomeUnknown: true };
        }
        return queuedJob();
      },
    });
    const reconciledResult = await runE4DOwnerSend(reconciled);
    assert.equal(reconciledResult.outcome, "outcome_unknown");
    assert.equal(reconciledResult.terminal, true);

    const closeFailed = deps({
      async closeGates() {
        closeFailed.calls.push("closeGates");
        return false;
      },
    });
    const closeFailedResult = await runE4DOwnerSend(closeFailed);
    assert.equal(closeFailedResult.code, "gates_still_open");
    assert.equal(closeFailedResult.terminal, true);
  });

  await pass("concurrent owner clicks share one in-flight guard and the worker claim", async () => {
    let claimed = false;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const shared = deps({
      async invokeWorkerOnce() {
        shared.calls.push("invokeWorkerOnce");
        if (claimed) {
          return { ok: false, code: "already_attempted" };
        }
        claimed = true;
        await gate;
        return {
          ok: true,
          providerMessageId: "provider-1",
          providerAccepted: true,
          deliveryProven: false,
          status: "submitted",
        };
      },
      async waitForDelivery() {
        return {
          ...queuedMessage(),
          status: "sent",
          providerMessageId: "provider-1",
        };
      },
    });

    const first = runE4DOwnerSend(shared);
    const second = runE4DOwnerSend(shared);
    release?.();
    const results = await Promise.all([first, second]);
    assert.equal(shared.calls.filter((item) => item === "invokeWorkerOnce").length, 2);
    assert.equal(results.filter((item) => item.outcome === "accepted").length, 1);
    assert.equal(results.filter((item) => item.outcome === "blocked").length, 1);
  });

  await pass("sources keep the owner button server-side, owner-only, and off the batch worker", () => {
    const action = source("app/dashboard/communications/_lib/e4d-owner-send-action.ts");
    const button = source("app/dashboard/communications/_components/E4DOwnerSendButton.tsx");
    const page = source("app/dashboard/communications/emailing/page.tsx");
    const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");
    const route = source("app/api/communications/e4d-controlled-test/route.ts");
    const worker = source("lib/communications/e4d-worker-run.ts");
    const batch = source("app/api/communications/process-queue/route.ts");

    assert.equal(COMMUNICATIONS_SENDING_ENABLED, false);
    assert.equal(E4D_CONTROLLED_ACTIVATION_ENABLED, true);
    assert.equal(isCommunicationsSendingEnabled(true), false);
    assert.match(action, /export async function sendE4DTestEmailAction\(\)/);
    assert.doesNotMatch(action, /sendE4DTestEmailAction\([^)]+/);
    assert.match(action, /isClubOwnerProfile/);
    assert.match(action, /runE4DControlledTestWorker/);
    assert.match(action, /ownerSendInFlight/);
    assert.match(action, /closeGates/);
    assert.match(action, /isNextRedirect/);
    assert.match(action, /shouldCloseFinishedE4DGates/);
    assert.match(action, /gates_still_open/);
    assert.match(action, /sendingEnabled \? \{ updated_at/);
    assert.match(action, /code: "send_not_started"/);
    assert.ok(
      action.indexOf("getDashboardAccess") < action.indexOf("ownerSendInFlight = true")
    );
    assert.doesNotMatch(action, /process-queue/);
    assert.doesNotMatch(action, /claim_communication_send_jobs/);
    assert.doesNotMatch(action, /COMMUNICATIONS_WORKER_SECRET/);
    assert.match(button, /Send E4D Test Email|e4dSendButton/);
    assert.match(button, /sendE4DTestEmailAction\(\)/);
    assert.match(button, /disabled=\{busy \|\| locked\}/);
    assert.match(button, /inFlight\.current/);
    assert.match(button, /next\.code === "in_flight"/);
    assert.match(button, /next\.terminal/);
    assert.doesNotMatch(button, /COMMUNICATIONS_WORKER_SECRET/);
    assert.match(page, /isClubOwnerProfile/);
    assert.match(page, /showE4DOwnerSend/);
    assert.match(workspace, /showE4DOwnerSend \? <E4DOwnerSendButton/);
    assert.match(route, /COMMUNICATIONS_WORKER_SECRET/);
    assert.match(worker, /claim_communication_e4d_test_job/);
    assert.doesNotMatch(worker, /claim_communication_send_jobs/);
    assert.match(batch, /runCommunicationsQueueWorker/);
    assert.match(source("lib/communications/queue-worker.ts"), /isCommunicationsSendingEnabled/);
    assert.doesNotMatch(batch, /runE4DControlledTestWorker/);
    assert.doesNotMatch(action, /vesna@/);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
