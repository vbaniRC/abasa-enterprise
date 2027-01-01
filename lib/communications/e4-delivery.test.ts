import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { processCommunicationQueue, type QueueJob } from "./queue";
import { createResendCommunicationsAdapter } from "./resend-adapter";
import { resolveSenderIdentity } from "./sender-identity";
import { COMMUNICATIONS_SENDING_ENABLED } from "./sending-gate";
import { applyDeliveryEventStatus } from "./status";
import { buildPersonalizedSnapshot } from "./snapshot";
import { evaluateSendingLimits, resolveSendingLimits } from "./limits";
import { processResendWebhook } from "./webhook";

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`PASS ${label}`);
    });
}

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function signedHeaders(payload: string, secretB64: string) {
  const id = "evt_test";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", Buffer.from(secretB64, "base64"))
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");
  return {
    "svix-id": id,
    "svix-timestamp": timestamp,
    "svix-signature": `v1,${signature}`,
  };
}

async function main() {
  const message = {
    idempotencyKey: "e4:club:camp:recip",
    fromDisplayName: "Club A",
    fromAddress: "noreply@mail.abasa.test",
    to: "ana@example.test",
    replyTo: "office-a@example.test",
    subject: "Hello",
    html: "<p>Hi</p>",
    text: "Hi",
  };

  await pass("successful provider acceptance returns provider id", async () => {
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ id: "re_123" }), { status: 200 }),
    });
    const result = await adapter.sendSingle(message);
    assert.equal(result.accepted, true);
    assert.equal(result.providerMessageId, "re_123");
  });

  await pass("provider rejection is normalized", async () => {
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () => new Response("nope", { status: 422 }),
    });
    await assert.rejects(() => adapter.sendSingle(message));
    assert.equal(adapter.normalizeError(new Error("invalid provider request")).code, "invalid_request");
  });

  await pass("rate limiting is retryable", async () => {
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () => new Response("slow down", { status: 429 }),
    });
    await assert.rejects(() => adapter.sendSingle(message));
    const normalized = adapter.normalizeError(new Error("rate limited"));
    assert.equal(normalized.code, "rate_limited");
    assert.equal(normalized.retryable, true);
  });

  await pass("timeout is ambiguous and retry uses the same idempotency key", async () => {
    const keys: string[] = [];
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.abasa.test",
      timeoutMs: 20,
      fetchImpl: async (_url, init) => {
        keys.push(String((init?.headers as Record<string, string>)["Idempotency-Key"]));
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 50);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        });
        return new Response(JSON.stringify({ id: "late" }), { status: 200 });
      },
    });
    await assert.rejects(() => adapter.sendSingle(message));
    const normalized = adapter.normalizeError(new Error("timed out"));
    assert.equal(normalized.ambiguous, true);
    assert.equal(keys[0], message.idempotencyKey);
  });

  await pass("unknown outcome is not treated as proof that nothing was sent", () => {
    const adapter = createResendCommunicationsAdapter();
    const normalized = adapter.normalizeError(new Error("network failure"));
    assert.equal(normalized.code, "unknown_outcome");
    assert.equal(normalized.ambiguous, true);
  });

  await pass("idempotent retry reuses the provider key", async () => {
    const keys: string[] = [];
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async (_url, init) => {
        keys.push(String((init?.headers as Record<string, string>)["Idempotency-Key"]));
        return new Response(JSON.stringify({ id: "re_same" }), { status: 200 });
      },
    });
    await adapter.sendSingle(message);
    await adapter.sendSingle(message);
    assert.deepEqual(keys, [message.idempotencyKey, message.idempotencyKey]);
  });

  await pass("batch partial failure surfaces unknown outcome", async () => {
    const adapter = createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.abasa.test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ data: [{ id: "re_1" }] }), { status: 200 }),
    });
    await assert.rejects(() => adapter.sendBatch([message, { ...message, idempotencyKey: "k2", to: "b@example.test" }]));
  });

  await pass("invalid sender configuration fails closed", () => {
    assert.equal(
      resolveSenderIdentity({
        displayName: "Club A",
        fromAddress: "noreply@abasa.invalid",
        verifiedDomain: "abasa.invalid",
        replyMode: "no_reply",
        replyToEmail: null,
        replyToConfirmed: false,
      }).ok,
      false
    );
    assert.equal(
      resolveSenderIdentity({
        displayName: "Club A",
        fromAddress: "noreply@mail.abasa.test",
        verifiedDomain: "mail.abasa.test",
        replyMode: "reply_enabled",
        replyToEmail: null,
        replyToConfirmed: false,
      }).ok,
      false
    );
  });

  await pass("duplicate job execution does not send twice when provider id exists", async () => {
    let sends = 0;
    const jobs: QueueJob[] = [
      {
        id: "job-1",
        clubId: "club",
        campaignId: "camp",
        messageId: "msg",
        idempotencyKey: "e4:1",
        attemptCount: 1,
        status: "claimed",
        providerMessageId: "re_existing",
        message,
      },
    ];
    const submitted: string[] = [];
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          sends += 1;
          return { provider: "resend", providerMessageId: "re_new", accepted: true };
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return jobs;
        },
        async markSubmitted(_id, providerMessageId) {
          submitted.push(providerMessageId);
        },
        async markRetry() {},
        async markUnknown() {},
        async markDead() {},
      },
    });
    assert.equal(sends, 0);
    assert.deepEqual(submitted, ["re_existing"]);
  });

  await pass("cancelled jobs are not sent after claim", async () => {
    let sends = 0;
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          sends += 1;
          return { provider: "resend", providerMessageId: "re_cancel", accepted: true };
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [
            {
              id: "job-cancel",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:cancel",
              attemptCount: 1,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async isCancelled() {
          return true;
        },
        async markSubmitted() {
          throw new Error("cancelled job must not complete as submitted");
        },
        async markRetry() {},
        async markUnknown() {},
        async markDead() {},
      },
    });
    assert.equal(sends, 0);
  });

  await pass("queue stays idle when sending is disabled", async () => {
    const result = await processCommunicationQueue({
      provider: createResendCommunicationsAdapter(),
      workerId: "w1",
      sendingEnabled: false,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          throw new Error("must not claim");
        },
        async markSubmitted() {},
        async markRetry() {},
        async markUnknown() {},
        async markDead() {},
      },
    });
    assert.equal(result.skipped, true);
  });

  await pass("retry backoff and terminal failure are explicit", async () => {
    const outcomes: string[] = [];
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          throw new Error("rate limited");
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 2,
      store: {
        async claim() {
          return [
            {
              id: "job-retry",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:retry",
              attemptCount: 1,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async markSubmitted() {},
        async markRetry() {
          outcomes.push("retry");
        },
        async markUnknown() {},
        async markDead() {
          outcomes.push("dead");
        },
      },
    });
    assert.deepEqual(outcomes, ["retry"]);

    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          throw new Error("invalid provider request");
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 2,
      store: {
        async claim() {
          return [
            {
              id: "job-dead",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:dead",
              attemptCount: 2,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async markSubmitted() {},
        async markRetry() {
          outcomes.push("retry");
        },
        async markUnknown() {},
        async markDead() {
          outcomes.push("dead");
        },
      },
    });
    assert.equal(outcomes.includes("dead"), true);
  });

  await pass("sending limits are enforced", () => {
    const limits = resolveSendingLimits();
    assert.equal(
      evaluateSendingLimits({
        limits,
        eligibleCount: limits.campaignRecipientLimit + 1,
        clubSentToday: 0,
        clubQueued: 0,
      }).ok,
      false
    );
  });

  const secret = Buffer.from("communications-e4-test-secret").toString("base64");

  await pass("valid and invalid webhook signatures", async () => {
    const payload = JSON.stringify({
      type: "email.delivered",
      created_at: "2026-12-30T10:00:00.000Z",
      data: { email_id: "re_123" },
    });
    const provider = createResendCommunicationsAdapter();
    const invalid = await processResendWebhook({
      provider,
      payload,
      headers: { "svix-id": "evt_test", "svix-timestamp": "1", "svix-signature": "v1,nope" },
      secret: `whsec_${secret}`,
      findMessageByProviderId: async () => null,
      hasEvent: async () => false,
      recordEvent: async () => {},
      updateStatus: async () => {},
      suppress: async () => {},
    });
    assert.equal(invalid.ok, false);

    const recorded: string[] = [];
    const valid = await processResendWebhook({
      provider,
      payload,
      headers: signedHeaders(payload, secret),
      secret: `whsec_${secret}`,
      findMessageByProviderId: async () => ({
        id: "msg-1",
        clubId: "club-a",
        status: "sent",
        providerMessageId: "re_123",
        recipientEmail: "ana@example.test",
      }),
      hasEvent: async () => false,
      recordEvent: async (event) => {
        recorded.push(event.providerEventId);
      },
      updateStatus: async () => {},
      suppress: async () => {},
    });
    assert.equal(valid.ok, true);
    assert.equal(recorded.length, 1);
  });

  await pass("duplicate, unknown, and out-of-order webhook events", async () => {
    const payload = JSON.stringify({
      type: "email.sent",
      data: { email_id: "re_123" },
    });
    const provider = createResendCommunicationsAdapter();
    const duplicate = await processResendWebhook({
      provider,
      payload,
      headers: signedHeaders(payload, secret),
      secret: `whsec_${secret}`,
      findMessageByProviderId: async () => ({
        id: "msg-1",
        clubId: "club-a",
        status: "delivered",
        providerMessageId: "re_123",
        recipientEmail: "ana@example.test",
      }),
      hasEvent: async () => true,
      recordEvent: async () => {
        throw new Error("duplicate must not record");
      },
      updateStatus: async () => {},
      suppress: async () => {},
    });
    assert.equal(duplicate.ok, true);
    assert.equal(duplicate.duplicate, true);

    const unknown = await processResendWebhook({
      provider,
      payload,
      headers: signedHeaders(payload, secret),
      secret: `whsec_${secret}`,
      findMessageByProviderId: async () => null,
      hasEvent: async () => false,
      recordEvent: async () => {},
      updateStatus: async () => {},
      suppress: async () => {},
    });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, "unknown_message");
    assert.equal(unknown.httpStatus, 503);

    const stored: string[] = [];
    const unmatched = await processResendWebhook({
      provider,
      payload,
      headers: signedHeaders(payload, secret),
      secret: `whsec_${secret}`,
      findMessageByProviderId: async () => null,
      hasEvent: async () => false,
      storeUnmatched: async (event) => {
        stored.push(event.providerMessageId);
      },
      recordEvent: async () => {
        throw new Error("unmatched events must not attach yet");
      },
      updateStatus: async () => {},
      suppress: async () => {},
    });
    assert.equal(unmatched.ok, true);
    assert.deepEqual(stored, ["re_123"]);

    assert.equal(applyDeliveryEventStatus("delivered", "sent"), "delivered");
    assert.equal(applyDeliveryEventStatus("sent", "delivered"), "delivered");
  });

  await pass("bounce and complaint create suppressions", async () => {
    const payload = JSON.stringify({
      type: "email.bounced",
      data: { email_id: "re_123" },
    });
    const suppressed: string[] = [];
    const result = await processResendWebhook({
      provider: createResendCommunicationsAdapter(),
      payload,
      headers: signedHeaders(payload, secret),
      secret: `whsec_${secret}`,
      findMessageByProviderId: async () => ({
        id: "msg-1",
        clubId: "club-a",
        status: "sent",
        providerMessageId: "re_123",
        recipientEmail: "ana@example.test",
      }),
      hasEvent: async () => false,
      recordEvent: async () => {},
      updateStatus: async () => {},
      suppress: async (input) => {
        suppressed.push(`${input.clubId}:${input.reason}`);
      },
    });
    assert.equal(result.ok, true);
    assert.deepEqual(suppressed, ["club-a:bounce"]);
  });

  await pass("shared-address personalization uses neutral fallbacks", () => {
    const snapshot = buildPersonalizedSnapshot({
      subject: "Hello {{member_first_name}}",
      htmlBody: "<p>{{member_first_name}} {{parent_first_name}}</p>",
      recipient: {
        key: "shared",
        sourceKind: "parent",
        displayName: "Parent",
        emailOriginal: "family@example.test",
        emailNormalized: "family@example.test",
        classification: "eligible",
        memberId: null,
        parentId: 1,
        coachId: null,
        groupId: null,
        programId: null,
        relatedMemberIds: [1, 2],
        relatedMemberNames: ["Ana A", "Iva A"],
        parentFirstName: "Parent",
        parentLastName: "A",
        memberFirstName: "Ana",
        memberLastName: "A",
        sharedAddress: true,
      },
      branding: {
        clubName: "Club A",
        displayName: "Club A",
        officialEmail: "office-a@example.test",
        brandingEnabled: true,
      },
      brandingEnabled: true,
    });
    assert.match(snapshot.subject, /Member/);
    assert.doesNotMatch(snapshot.subject, /Ana/);
    assert.match(snapshot.html, /Parent/);
  });

  await pass("personalized HTML escapes recipient names", () => {
    const snapshot = buildPersonalizedSnapshot({
      subject: "Hello {{member_first_name}}",
      htmlBody: "<p>Hi {{member_first_name}}</p>",
      recipient: {
        key: "member:1",
        sourceKind: "member",
        displayName: "Ana",
        emailOriginal: "ana@example.test",
        emailNormalized: "ana@example.test",
        classification: "eligible",
        memberId: 1,
        parentId: null,
        coachId: null,
        groupId: null,
        programId: null,
        relatedMemberIds: [1],
        relatedMemberNames: ["<b>Ana</b>"],
        parentFirstName: null,
        parentLastName: null,
        memberFirstName: "<b>Ana</b>",
        memberLastName: "A",
        sharedAddress: false,
      },
      branding: {
        clubName: "Club A",
        displayName: "Club A",
        officialEmail: "office-a@example.test",
        brandingEnabled: true,
      },
      brandingEnabled: true,
    });
    assert.match(snapshot.html, /&lt;b&gt;Ana&lt;\/b&gt;/);
    assert.doesNotMatch(snapshot.html, /<b>Ana<\/b>/);
  });

  await pass("unknown retry reuses the same idempotency key and stops at the ceiling", async () => {
    const keys: string[] = [];
    const unknowns: string[] = [];
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle(outbound) {
          keys.push(outbound.idempotencyKey);
          throw new Error("timed out");
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 2,
      store: {
        async claim() {
          return [
            {
              id: "job-unknown",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:unknown",
              attemptCount: 1,
              status: "claimed",
              providerMessageId: null,
              message: { ...message, idempotencyKey: "e4:unknown" },
            },
          ];
        },
        async markSubmitted() {},
        async markRetry() {},
        async markUnknown(_id, code) {
          unknowns.push(code);
        },
        async markDead() {},
      },
    });
    assert.deepEqual(keys, ["e4:unknown"]);
    assert.deepEqual(unknowns, ["timeout"]);

    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          throw new Error("must not resend after the retry ceiling");
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 2,
      store: {
        async claim() {
          return [
            {
              id: "job-unknown",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:unknown",
              attemptCount: 3,
              status: "claimed",
              providerMessageId: null,
              message: { ...message, idempotencyKey: "e4:unknown" },
            },
          ];
        },
        async markSubmitted() {},
        async markRetry() {},
        async markUnknown(_id, code) {
          unknowns.push(code);
        },
        async markDead() {},
      },
    });
    assert.equal(unknowns.includes("unknown_exhausted"), true);
  });

  await pass("send-time suppression blocks the provider call", async () => {
    let sends = 0;
    const suppressed: string[] = [];
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          sends += 1;
          return { provider: "resend", providerMessageId: "re_blocked", accepted: true };
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [
            {
              id: "job-suppressed",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:suppressed",
              attemptCount: 1,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async revalidate() {
          return { eligible: false, skipReason: "suppressed" };
        },
        async markSubmitted() {
          throw new Error("suppressed recipient must not be submitted");
        },
        async markRetry() {},
        async markUnknown() {},
        async markDead() {},
        async markSuppressed(_id, code) {
          suppressed.push(code);
        },
      },
    });
    assert.equal(sends, 0);
    assert.deepEqual(suppressed, ["suppressed"]);
  });

  await pass("unknown retry is not cancelled when the recipient later becomes suppressed", async () => {
    let sends = 0;
    const unknowns: string[] = [];
    const suppressed: string[] = [];
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          sends += 1;
          return { provider: "resend", providerMessageId: "re_late", accepted: true };
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [
            {
              id: "job-unknown-suppressed",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:unknown-suppressed",
              attemptCount: 2,
              priorUnknown: true,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async revalidate() {
          return { eligible: false, skipReason: "suppressed" };
        },
        async markSubmitted() {
          throw new Error("suppressed unknown retry must not invent a new submission");
        },
        async markRetry() {},
        async markUnknown(_id, code) {
          unknowns.push(code);
        },
        async markDead() {
          throw new Error("unknown retry must not be dead-lettered");
        },
        async markSuppressed(_id, code) {
          suppressed.push(code);
        },
      },
    });
    assert.equal(sends, 0);
    assert.deepEqual(suppressed, ["suppressed"]);
    assert.deepEqual(unknowns, []);
  });

  await pass("eligibility lookup failure on an unknown retry stays reconcilable", async () => {
    const unknowns: string[] = [];
    const dead: string[] = [];
    await processCommunicationQueue({
      provider: createResendCommunicationsAdapter(),
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 2,
      store: {
        async claim() {
          return [
            {
              id: "job-unknown-lookup",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:unknown-lookup",
              attemptCount: 2,
              priorUnknown: true,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async revalidate() {
          throw new Error("eligibility unavailable");
        },
        async markSubmitted() {},
        async markRetry() {
          throw new Error("unknown lookup failure must not become a clean retry");
        },
        async markUnknown(_id, code) {
          unknowns.push(code);
        },
        async markDead(_id, code) {
          dead.push(code);
        },
      },
    });
    assert.deepEqual(unknowns, ["eligibility_unavailable"]);
    assert.deepEqual(dead, []);
  });

  await pass("eligibility lookup failure fails closed without a provider call", async () => {
    let sends = 0;
    const retries: string[] = [];
    await processCommunicationQueue({
      provider: {
        ...createResendCommunicationsAdapter(),
        async sendSingle() {
          sends += 1;
          return { provider: "resend", providerMessageId: "re_fail", accepted: true };
        },
      },
      workerId: "w1",
      sendingEnabled: true,
      maxBatchSize: 10,
      maxRetryAttempts: 5,
      store: {
        async claim() {
          return [
            {
              id: "job-lookup",
              clubId: "club",
              campaignId: "camp",
              messageId: "msg",
              idempotencyKey: "e4:lookup",
              attemptCount: 1,
              status: "claimed",
              providerMessageId: null,
              message,
            },
          ];
        },
        async revalidate() {
          throw new Error("eligibility unavailable");
        },
        async markSubmitted() {},
        async markRetry(_id, _delay, code) {
          retries.push(code);
        },
        async markUnknown() {},
        async markDead() {},
      },
    });
    assert.equal(sends, 0);
    assert.deepEqual(retries, ["eligibility_unavailable"]);
  });

  await pass("E4 sources keep sending closed and never require production credentials", () => {
    assert.equal(COMMUNICATIONS_SENDING_ENABLED, false);
    const files = [
      "lib/communications/resend-adapter.ts",
      "lib/communications/queue.ts",
      "lib/communications/webhook.ts",
      "app/api/communications/process-queue/route.ts",
      "app/api/communications/webhooks/resend/route.ts",
      "app/dashboard/communications/_lib/delivery-actions.ts",
      "app/dashboard/communications/_components/ComposeWorkspace.tsx",
      "supabase/migrations/20261230140000_communications_e4_delivery_v1.sql",
      "supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql",
    ];
    for (const file of files) {
      const text = source(file);
      assert.doesNotMatch(text, /grvomwpejsgokxcandkr/);
    }
    assert.match(source("app/dashboard/communications/_lib/delivery-actions.ts"), /sending_disabled/);
    assert.match(source("app/dashboard/communications/_lib/delivery-actions.ts"), /requireCommunicationsManager/);
    assert.match(source("app/api/communications/webhooks/resend/route.ts"), /verifyWebhookSignature|processResendWebhook/);
    assert.doesNotMatch(
      source("app/api/communications/webhooks/resend/route.ts"),
      /communication_unmatched_provider_events/
    );
    assert.match(
      source("supabase/migrations/20261230140000_communications_e4_delivery_v1.sql"),
      /Provider acceptance is irreversible/
    );
    assert.match(source("supabase/migrations/20261230140000_communications_e4_delivery_v1.sql"), /sending_enabled boolean not null default false/);
    assert.match(source("supabase/migrations/20261230140000_communications_e4_delivery_v1.sql"), /Client-supplied p_email is ignored/);
    assert.match(source("supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql"), /reconcile/);
    assert.match(
      source("supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql"),
      /provider_outcome_unknown/
    );
    assert.match(source("lib/communications/queue-worker.ts"), /revalidate_communication_send_job/);
    assert.match(source("app/api/communications/process-queue/route.ts"), /runCommunicationsQueueWorker/);
    assert.equal(COMMUNICATIONS_SENDING_ENABLED, false);
    assert.doesNotMatch(source("app/auth/register/page.tsx"), /process-queue/);
    assert.doesNotMatch(source("app/api/send-email/route.ts"), /resend-adapter/);
    assert.match(
      source("lib/communications/resend-adapter.ts"),
      /process\.env\.COMMUNICATIONS_RESEND_API_KEY/
    );
    assert.doesNotMatch(
      source("lib/communications/resend-adapter.ts"),
      /process\.env\.RESEND_API_KEY/
    );
    assert.match(source("app/auth/register/page.tsx"), /supabase\.auth\.signUp/);
    assert.match(source("app/auth/login/page.tsx"), /resetPasswordForEmail/);
    assert.match(source("app/auth/verify/page.tsx"), /supabase\.auth\.resend/);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
