import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { processCommunicationQueue, type QueueJob } from "./queue";
import { createResendCommunicationsAdapter } from "./resend-adapter";
import {
  COMMUNICATIONS_SENDING_ENABLED,
  isCommunicationsSendingEnabled,
} from "./sending-gate";
import {
  communicationsClaimLimit,
  communicationsWorkerAuthorized,
  everydaySendPhase,
  isHistoricalE4DDraft,
  shouldCloseFinishedE4DGates,
} from "./e5-send";
import { E4D_TEST_DRAFT_ID } from "./e4d-controlled-test";
import { processResendWebhook } from "./webhook";
import { createHmac } from "node:crypto";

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

function job(overrides: Partial<QueueJob> = {}): QueueJob {
  return {
    id: "job-1",
    clubId: "club-a",
    campaignId: "campaign-a",
    messageId: "message-a",
    idempotencyKey: "e4:club-a:campaign-a:recipient-a",
    attemptCount: 1,
    status: "claimed",
    providerMessageId: null,
    message: {
      idempotencyKey: "e4:club-a:campaign-a:recipient-a",
      fromDisplayName: "Club A",
      fromAddress: "noreply@mail.abasa.test",
      to: "member@example.test",
      subject: "Hello",
      html: "<p>Hello</p>",
      text: "Hello",
    },
    ...overrides,
  };
}

async function main() {
  await pass("application gate is open and the database gate still blocks sending", () => {
    assert.equal(COMMUNICATIONS_SENDING_ENABLED, true);
    assert.equal(isCommunicationsSendingEnabled(true), true);
    assert.equal(isCommunicationsSendingEnabled(false), false);
    assert.match(
      source("lib/communications/sending-gate.ts"),
      /export const COMMUNICATIONS_SENDING_ENABLED = true/
    );
    assert.doesNotMatch(
      source("supabase/migrations/20261230140000_communications_e4_delivery_v1.sql"),
      /sending_enabled\s*=\s*true/
    );
  });

  await pass("E4D cleanup does not close a general E5 sending session", () => {
    assert.equal(
      shouldCloseFinishedE4DGates({
        e4dOnlyConfirm: false,
        jobStatus: "submitted",
        leaseActive: false,
        ownerSendInFlight: false,
        openedAtMs: Date.now() - 120_000,
        nowMs: Date.now(),
      }),
      false
    );
    assert.equal(
      shouldCloseFinishedE4DGates({
        e4dOnlyConfirm: true,
        jobStatus: "submitted",
        leaseActive: false,
        ownerSendInFlight: false,
        openedAtMs: Date.now() - 120_000,
        nowMs: Date.now(),
      }),
      true
    );
    assert.equal(
      shouldCloseFinishedE4DGates({
        e4dOnlyConfirm: true,
        jobStatus: "queued",
        leaseActive: false,
        ownerSendInFlight: false,
        openedAtMs: Date.now() - 10_000,
        nowMs: Date.now(),
      }),
      false
    );
    const page = source("app/dashboard/communications/emailing/page.tsx");
    const cleanup = source("app/dashboard/communications/_lib/e4d-owner-send-action.ts");
    assert.match(page, /closeFinishedE4DGates/);
    assert.match(cleanup, /shouldCloseFinishedE4DGates/);
    assert.match(cleanup, /e4dOnlyConfirm: row\?\.e4d_only_confirm === true/);
  });

  await pass("normal confirm uses the general RPC and refuses the historical E4D draft", () => {
    const action = source("app/dashboard/communications/_lib/delivery-actions.ts");
    assert.match(action, /requireCommunicationsManager/);
    assert.match(action, /confirm_communication_campaign_send/);
    assert.doesNotMatch(action, /rpc\("confirm_communication_e4d_campaign_send"/);
    assert.match(action, /rpc\("confirm_communication_campaign_send"/);
    assert.doesNotMatch(action, /p_club_id/);
    assert.match(action, /sending_disabled/);
    assert.match(action, /isHistoricalE4DDraft/);
    assert.match(action, /runCommunicationsQueueWorker/);
    assert.equal(isHistoricalE4DDraft(E4D_TEST_DRAFT_ID), true);
    assert.equal(isHistoricalE4DDraft("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), false);
  });

  await pass("worker auth accepts the worker secret or cron secret and rejects others", () => {
    assert.equal(
      communicationsWorkerAuthorized("Bearer worker-secret", {
        workerSecret: "worker-secret",
        cronSecret: "cron-secret",
      }),
      true
    );
    assert.equal(
      communicationsWorkerAuthorized("Bearer cron-secret", {
        workerSecret: "worker-secret",
        cronSecret: "cron-secret",
      }),
      true
    );
    assert.equal(
      communicationsWorkerAuthorized("Bearer other", {
        workerSecret: "worker-secret",
        cronSecret: "cron-secret",
      }),
      false
    );
    assert.equal(
      communicationsWorkerAuthorized("", { workerSecret: null, cronSecret: null }),
      false
    );
  });

  await pass("cron and confirm both recover the existing queue without bypassing gates", () => {
    const route = source("app/api/communications/process-queue/route.ts");
    const worker = source("lib/communications/queue-worker.ts");
    const cron = source("vercel.json");
    assert.match(route, /export async function GET/);
    assert.match(route, /export async function POST/);
    assert.match(route, /CRON_SECRET/);
    assert.match(route, /COMMUNICATIONS_WORKER_SECRET/);
    assert.match(worker, /isCommunicationsSendingEnabled/);
    assert.match(worker, /claim_communication_send_jobs/);
    assert.match(worker, /revalidate_communication_send_job/);
    assert.match(worker, /communicationsClaimLimit/);
    assert.equal(communicationsClaimLimit(45_000, 10), 2);
    assert.equal(communicationsClaimLimit(20_000, 10), 1);
    assert.equal(communicationsClaimLimit(19_999, 10), 0);
    assert.equal(communicationsClaimLimit(45_000, 1), 1);
    assert.equal(communicationsClaimLimit(29_999, 10), 1);
    const confirmBudget = source("app/dashboard/communications/_lib/delivery-actions.ts");
    assert.match(confirmBudget, /workerId: "confirm-communications-worker",\n      maxRounds: 4,\n      budgetMs: 30_000,/);
    assert.match(confirmBudget, /workerId: "communications-recovery-worker",\n      maxRounds: 4,\n      budgetMs: 30_000,/);
    assert.doesNotMatch(worker, /claim_communication_e4d_test_job/);
    assert.match(cron, /\/api\/communications\/process-queue/);
    assert.match(cron, /\* \* \* \* \*/);
    const recovery = source("app/dashboard/communications/_lib/delivery-actions.ts");
    assert.match(recovery, /recoverEverydayCommunicationsQueue/);
    assert.match(
      recovery,
      /export async function recoverEverydayCommunicationsQueue\(\) \{\n  const access = await requireCommunicationsManager\(\);/
    );
  });

  await pass("closed sending gate skips provider calls", async () => {
    let sends = 0;
    const result = await processCommunicationQueue({
      provider: {
        name: "resend",
        async sendSingle() {
          sends += 1;
          return { provider: "resend", providerMessageId: "msg", accepted: true };
        },
        async sendBatch() {
          sends += 1;
          return [];
        },
        normalizeError() {
          return {
            provider: "resend",
            code: "unknown",
            retryable: false,
            ambiguous: true,
            message: "unknown",
          };
        },
        normalizeDeliveryEvent() {
          return null;
        },
        verifyWebhookSignature() {
          return { ok: true };
        },
      },
      workerId: "e5",
      sendingEnabled: false,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          throw new Error("claim must not run while sending is disabled");
        },
        async markSubmitted() {},
        async markRetry() {},
        async markUnknown() {},
        async markDead() {},
      },
    });
    assert.equal(result.skipped, true);
    assert.equal(sends, 0);
  });

  await pass("mocked provider outcomes stay idempotent and do not blind-resend unknown results", async () => {
    const outcomes: string[] = [];
    let sends = 0;
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "communications-test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () => {
        sends += 1;
        return new Response(JSON.stringify({ id: "provider-1" }), { status: 200 });
      },
    });

    await processCommunicationQueue({
      provider: adapter,
      workerId: "e5",
      sendingEnabled: true,
      maxBatchSize: 1,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [job({ providerMessageId: "provider-1" })];
        },
        async markSubmitted(_id, providerMessageId) {
          outcomes.push(`submitted:${providerMessageId}`);
        },
        async markRetry() {
          outcomes.push("retry");
        },
        async markUnknown() {
          outcomes.push("unknown");
        },
        async markDead() {
          outcomes.push("dead");
        },
      },
    });
    assert.equal(sends, 0);
    assert.deepEqual(outcomes, ["submitted:provider-1"]);

    const retrying = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "communications-test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () => new Response("nope", { status: 503 }),
    });
    const retries: string[] = [];
    await processCommunicationQueue({
      provider: retrying,
      workerId: "e5",
      sendingEnabled: true,
      maxBatchSize: 1,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [job()];
        },
        async markSubmitted() {},
        async markRetry(_id, _delay, code) {
          retries.push(code);
        },
        async markUnknown() {},
        async markDead() {},
      },
    });
    assert.deepEqual(retries, ["unavailable"]);

    const timeoutAdapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "communications-test-key",
      verifiedDomain: "mail.abasa.test",
      timeoutMs: 5,
      fetchImpl: async (_url, init) => {
        await new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        });
        return new Response("{}", { status: 200 });
      },
    });
    const unknown: string[] = [];
    await processCommunicationQueue({
      provider: timeoutAdapter,
      workerId: "e5",
      sendingEnabled: true,
      maxBatchSize: 1,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [job()];
        },
        async markSubmitted() {},
        async markRetry() {
          unknown.push("retry");
        },
        async markUnknown(_id, code) {
          unknown.push(code);
        },
        async markDead() {},
      },
    });
    assert.deepEqual(unknown, ["timeout"]);

    const permanent = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "communications-test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ message: "invalid recipient" }), { status: 422 }),
    });
    const dead: string[] = [];
    await processCommunicationQueue({
      provider: permanent,
      workerId: "e5",
      sendingEnabled: true,
      maxBatchSize: 1,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [job()];
        },
        async markSubmitted() {},
        async markRetry() {
          dead.push("retry");
        },
        async markUnknown() {
          dead.push("unknown");
        },
        async markDead(_id, code) {
          dead.push(code);
        },
      },
    });
    assert.deepEqual(dead, ["invalid_request"]);
  });

  await pass("webhook signatures and duplicate events stay protected", async () => {
    const secret = Buffer.from("webhook-secret").toString("base64");
    const payload = JSON.stringify({
      type: "email.delivered",
      created_at: "2026-12-31T19:01:26.848Z",
      data: { email_id: "provider-1" },
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", Buffer.from(secret, "base64"))
      .update(`evt_e5.${timestamp}.${payload}`)
      .digest("base64");
    const adapter = createResendCommunicationsAdapter();
    let stored = 0;
    const accepted = await processResendWebhook({
      provider: adapter,
      payload,
      headers: {
        "svix-id": "evt_e5",
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
      secret,
      async findMessageByProviderId() {
        return {
          id: "message-a",
          clubId: "club-a",
          status: "sent",
          providerMessageId: "provider-1",
          recipientEmail: "member@example.test",
        };
      },
      async hasEvent() {
        return stored > 0;
      },
      async recordEvent() {
        stored += 1;
      },
      async updateStatus() {},
      async suppress() {},
    });
    assert.equal(accepted.ok, true);
    const duplicate = await processResendWebhook({
      provider: adapter,
      payload,
      headers: {
        "svix-id": "evt_e5",
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
      secret,
      async findMessageByProviderId() {
        return {
          id: "message-a",
          clubId: "club-a",
          status: "delivered",
          providerMessageId: "provider-1",
          recipientEmail: "member@example.test",
        };
      },
      async hasEvent() {
        return true;
      },
      async recordEvent() {
        stored += 1;
      },
      async updateStatus() {},
      async suppress() {},
    });
    assert.equal(duplicate.ok, true);
    assert.equal("duplicate" in duplicate && duplicate.duplicate, true);
    assert.equal(stored, 1);

    const rejected = await processResendWebhook({
      provider: adapter,
      payload,
      headers: {
        "svix-id": "evt_e5",
        "svix-timestamp": timestamp,
        "svix-signature": "v1,invalid",
      },
      secret,
      async findMessageByProviderId() {
        return null;
      },
      async hasEvent() {
        return false;
      },
      async recordEvent() {},
      async updateStatus() {},
      async suppress() {},
    });
    assert.equal(rejected.ok, false);
  });

  await pass("compose distinguishes queued from delivered and keeps history reachable", () => {
    const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
    assert.match(compose, /ConfirmDialog/);
    assert.match(compose, /if \(!showEmailPreview\) revealEmailPreview\(\);/);
    assert.match(compose, /readyToSend/);
    assert.match(compose, /confirmSend/);
    assert.match(compose, /cancelSend/);
    assert.match(compose, /sendInFlight/);
    assert.match(compose, /saveDraft\(\{ navigate: false \}\)/);
    assert.match(compose, /sendLocked/);
    assert.match(compose, /result\.ok/);
    assert.match(compose, /sendQueued/);
    assert.match(compose, /sendDelivered/);
    assert.match(compose, /viewSentHistory/);
    assert.match(compose, /leaveComposeSafe/);
    assert.match(compose, /sendingDisabled/);
    assert.doesNotMatch(compose, /window\.confirm/);
    assert.doesNotMatch(compose, /resend-adapter/);
    assert.equal(
      everydaySendPhase({
        campaignStatus: "queued",
        recipientCount: 2,
        sentCount: 0,
        deliveredCount: 0,
        failedCount: 0,
        bouncedCount: 0,
      }),
      "queued"
    );
    assert.equal(
      everydaySendPhase({
        campaignStatus: "sending",
        recipientCount: 2,
        sentCount: 1,
        deliveredCount: 0,
        failedCount: 0,
        bouncedCount: 0,
      }),
      "processing"
    );
    assert.equal(
      everydaySendPhase({
        campaignStatus: "delivered",
        recipientCount: 1,
        sentCount: 1,
        deliveredCount: 1,
        failedCount: 0,
        bouncedCount: 0,
      }),
      "delivered"
    );
    assert.equal(
      everydaySendPhase({
        campaignStatus: "failed",
        recipientCount: 1,
        sentCount: 0,
        deliveredCount: 0,
        failedCount: 1,
        bouncedCount: 0,
      }),
      "failed"
    );
  });

  await pass("claim SQL still recovers expired leases and skips locked jobs", () => {
    const sql = source(
      "supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql"
    );
    assert.match(sql, /for update skip locked/);
    assert.match(sql, /lease_expires_at < now\(\)/);
    assert.match(sql, /already_submitted/);
    assert.match(sql, /confirm_communication_campaign_send/);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
