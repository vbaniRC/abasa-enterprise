import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { CommunicationsProviderDisabledError } from "./errors";
import {
  createResendCommunicationsAdapter,
  normalizeResendDeliveryEvent,
  verifyResendWebhookSignature,
} from "./resend-adapter";

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`PASS ${label}`);
    });
}

async function main() {
  const adapter = createResendCommunicationsAdapter();

  await pass("E1 adapter never sends", async () => {
    await assert.rejects(
      () =>
        adapter.sendSingle({
          idempotencyKey: "k1",
          fromDisplayName: "Club A",
          fromAddress: "noreply@example.test",
          to: "member@example.test",
          subject: "Hello",
          html: "<p>Hi</p>",
        }),
      CommunicationsProviderDisabledError
    );
    await assert.rejects(
      () =>
        adapter.sendBatch([
          {
            idempotencyKey: "k2",
            fromDisplayName: "Club A",
            fromAddress: "noreply@example.test",
            to: "member@example.test",
            subject: "Hello",
            html: "<p>Hi</p>",
          },
        ]),
      CommunicationsProviderDisabledError
    );
  });

  await pass("provider errors are normalized without leaking secrets", () => {
    const normalized = adapter.normalizeError(
      new Error("unauthorized api_key=super-secret")
    );
    assert.equal(normalized.code, "unauthorized");
    assert.equal(normalized.retryable, false);
    assert.equal(normalized.message.includes("super-secret"), false);
    assert.equal(normalized.message.includes("api_key"), false);
  });

  await pass("delivery events distinguish sent from delivered", () => {
    const sent = normalizeResendDeliveryEvent({
      id: "evt_sent",
      type: "email.sent",
      created_at: "2026-12-29T20:00:00.000Z",
      data: { email_id: "msg_1" },
    });
    const delivered = normalizeResendDeliveryEvent({
      id: "evt_delivered",
      type: "email.delivered",
      data: { email_id: "msg_1" },
    });
    assert.equal(sent.eventType, "sent");
    assert.equal(delivered.eventType, "delivered");
    assert.equal(sent.providerEventId, "evt_sent");
    assert.equal(delivered.providerMessageId, "msg_1");

    const webhookDelivered = normalizeResendDeliveryEvent(
      {
        type: "email.delivered",
        data: { email_id: "msg_1" },
      },
      "svix_delivered_1"
    );
    const webhookBounced = normalizeResendDeliveryEvent(
      {
        type: "email.bounced",
        data: { email_id: "msg_1" },
      },
      "svix_bounced_1"
    );
    assert.equal(webhookDelivered.providerEventId, "svix_delivered_1");
    assert.equal(webhookBounced.providerEventId, "svix_bounced_1");
    assert.notEqual(
      webhookDelivered.providerEventId,
      webhookDelivered.providerMessageId
    );

    assert.throws(
      () =>
        normalizeResendDeliveryEvent({
          type: "email.delivered",
          data: { email_id: "msg_1" },
        }),
      /missing webhook event id/
    );
  });

  await pass("webhook verification rejects missing or invalid signatures", () => {
    assert.deepEqual(
      verifyResendWebhookSignature({
        payload: "{}",
        headers: {},
        secret: null,
      }),
      { ok: false, code: "missing_secret" }
    );

    const secret = Buffer.from("communications-e1-test-secret").toString("base64");
    const payload = '{"type":"email.delivered"}';
    const id = "msg_test";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", Buffer.from(secret, "base64"))
      .update(`${id}.${timestamp}.${payload}`)
      .digest("base64");

    assert.deepEqual(
      verifyResendWebhookSignature({
        payload,
        headers: {
          "svix-id": id,
          "svix-timestamp": timestamp,
          "svix-signature": `v1,${signature}`,
        },
        secret: `whsec_${secret}`,
      }),
      { ok: true }
    );

    assert.equal(
      verifyResendWebhookSignature({
        payload,
        headers: {
          "svix-id": id,
          "svix-timestamp": timestamp,
          "svix-signature": "v1,aaaa",
        },
        secret: `whsec_${secret}`,
      }).ok,
      false
    );
  });

  await pass("adapter source has no live network send", () => {
    const source = readFileSync(
      resolve("lib/communications/resend-adapter.ts"),
      "utf8"
    );
    assert.doesNotMatch(source, /api\.resend\.com/);
    assert.doesNotMatch(source, /fetch\(/);
    assert.doesNotMatch(source, /RESEND_API_KEY/);
    assert.match(source, /CommunicationsProviderDisabledError/);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
