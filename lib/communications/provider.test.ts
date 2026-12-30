import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  CommunicationsProviderDisabledError,
  CommunicationsProviderNotConfiguredError,
} from "./errors";
import {
  createResendCommunicationsAdapter,
  getCommunicationsProvider,
  normalizeResendDeliveryEvent,
  verifyResendWebhookSignature,
} from "./resend-adapter";
import { COMMUNICATIONS_SENDING_ENABLED } from "./sending-gate";

function pass(label: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`PASS ${label}`);
    });
}

async function main() {
  const adapter = createResendCommunicationsAdapter();

  await pass("default adapter never sends while the gate is closed", async () => {
    assert.equal(COMMUNICATIONS_SENDING_ENABLED, false);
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
    await assert.rejects(
      () =>
        getCommunicationsProvider({ sendingEnabled: true }).sendSingle({
          idempotencyKey: "k3",
          fromDisplayName: "Club A",
          fromAddress: "noreply@club.example",
          to: "member@example.test",
          subject: "Hello",
          html: "<p>Hi</p>",
        }),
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

  await pass("default provider path stays gated and does not require production credentials", () => {
    const source = readFileSync(
      resolve("lib/communications/resend-adapter.ts"),
      "utf8"
    );
    const gate = readFileSync(
      resolve("lib/communications/sending-gate.ts"),
      "utf8"
    );
    assert.match(gate, /COMMUNICATIONS_SENDING_ENABLED = false/);
    assert.match(source, /isCommunicationsSendingEnabled/);
    assert.match(source, /CommunicationsProviderDisabledError/);
    assert.match(source, /process\.env\.COMMUNICATIONS_RESEND_API_KEY/);
    assert.doesNotMatch(source, /process\.env\.RESEND_API_KEY/);
    assert.doesNotMatch(source, /NEXT_PUBLIC_.*RESEND/);
  });

  await pass("dedicated Communications key is required and legacy key is ignored", async () => {
    const previousDedicated = process.env.COMMUNICATIONS_RESEND_API_KEY;
    const previousLegacy = process.env.RESEND_API_KEY;
    const logs: string[] = [];
    const originalError = console.error;
    const originalLog = console.log;
    console.error = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };

    const message = {
      idempotencyKey: "dedicated-key-check",
      fromDisplayName: "Club A",
      fromAddress: "noreply@club.example",
      to: "member@example.test",
      subject: "Hello",
      html: "<p>Hi</p>",
    };

    try {
      delete process.env.COMMUNICATIONS_RESEND_API_KEY;
      process.env.RESEND_API_KEY = "legacy-test-key-must-not-be-used";

      let networkCalls = 0;
      const missingDedicated = createResendCommunicationsAdapter({
        sendingEnabled: true,
        verifiedDomain: "club.example",
        fetchImpl: async () => {
          networkCalls += 1;
          throw new Error("live network must not be called");
        },
      });
      await assert.rejects(
        () => missingDedicated.sendSingle(message),
        CommunicationsProviderNotConfiguredError
      );
      assert.equal(networkCalls, 0);

      process.env.COMMUNICATIONS_RESEND_API_KEY = "communications-test-key";
      const requests: Array<{ authorization: string | null; idempotency: string | null }> = [];
      const dedicated = createResendCommunicationsAdapter({
        sendingEnabled: true,
        verifiedDomain: "club.example",
        fetchImpl: async (_url, init) => {
          networkCalls += 1;
          const headers = new Headers(init?.headers);
          requests.push({
            authorization: headers.get("Authorization"),
            idempotency: headers.get("Idempotency-Key"),
          });
          return new Response(JSON.stringify({ id: "re_mock" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });
      const sent = await dedicated.sendSingle(message);
      assert.equal(sent.providerMessageId, "re_mock");
      assert.equal(networkCalls, 1);
      assert.equal(requests[0]?.authorization, "Bearer communications-test-key");
      assert.equal(requests[0]?.idempotency, "dedicated-key-check");
      assert.equal(
        requests[0]?.authorization?.includes("legacy-test-key-must-not-be-used"),
        false
      );

      const injected = createResendCommunicationsAdapter({
        sendingEnabled: true,
        apiKey: "injected-mock-key",
        verifiedDomain: "club.example",
        fetchImpl: async (_url, init) => {
          const headers = new Headers(init?.headers);
          requests.push({
            authorization: headers.get("Authorization"),
            idempotency: headers.get("Idempotency-Key"),
          });
          return new Response(JSON.stringify({ id: "re_injected" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });
      const injectedResult = await injected.sendSingle({
        ...message,
        idempotencyKey: "injected-key-check",
      });
      assert.equal(injectedResult.providerMessageId, "re_injected");
      assert.equal(requests[1]?.authorization, "Bearer injected-mock-key");

      const gated = createResendCommunicationsAdapter({
        verifiedDomain: "club.example",
        fetchImpl: async () => {
          throw new Error("gated adapter must not call the network");
        },
      });
      await assert.rejects(
        () => gated.sendSingle(message),
        CommunicationsProviderDisabledError
      );

      const joined = logs.join("\n");
      assert.equal(joined.includes("communications-test-key"), false);
      assert.equal(joined.includes("legacy-test-key-must-not-be-used"), false);
      assert.equal(joined.includes("injected-mock-key"), false);
    } finally {
      console.error = originalError;
      console.log = originalLog;
      if (previousDedicated === undefined) {
        delete process.env.COMMUNICATIONS_RESEND_API_KEY;
      } else {
        process.env.COMMUNICATIONS_RESEND_API_KEY = previousDedicated;
      }
      if (previousLegacy === undefined) {
        delete process.env.RESEND_API_KEY;
      } else {
        process.env.RESEND_API_KEY = previousLegacy;
      }
    }
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
