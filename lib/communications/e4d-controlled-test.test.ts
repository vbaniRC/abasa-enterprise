import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { resolveCommunicationRecipients } from "@/app/dashboard/communications/_lib/recipients";
import {
  E4D_TEST_BODY,
  E4D_TEST_CAMPAIGN_ID,
  E4D_TEST_CLUB_ID,
  E4D_TEST_COACH_ID,
  E4D_TEST_DRAFT_ID,
  E4D_TEST_FROM_ADDRESS,
  E4D_TEST_IDEMPOTENCY_KEY,
  E4D_TEST_RECIPIENT,
  E4D_TEST_SUBJECT,
  executeE4DAuthorisedSend,
  processE4DControlledTest,
  validateE4DConfirmSnapshot,
  validateE4DJobSnapshot,
  type E4DConfirmSnapshot,
  type E4DJobSnapshot,
  type E4DStore,
} from "./e4d-controlled-test";
import {
  createResendCommunicationsAdapter,
  getCommunicationsProvider,
  getE4DCommunicationsProvider,
} from "./resend-adapter";
import {
  COMMUNICATIONS_SENDING_ENABLED,
  E4D_CONTROLLED_ACTIVATION_ENABLED,
  isCommunicationsSendingEnabled,
  isE4DControlledActivationEnabled,
} from "./sending-gate";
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

function authorisedConfirm(
  overrides: Partial<E4DConfirmSnapshot> = {}
): E4DConfirmSnapshot {
  return {
    draftId: E4D_TEST_DRAFT_ID,
    campaignId: E4D_TEST_CAMPAIGN_ID,
    clubId: E4D_TEST_CLUB_ID,
    status: "draft",
    category: "operational",
    replyMode: "no_reply",
    subject: E4D_TEST_SUBJECT,
    text: E4D_TEST_BODY,
    html: E4D_TEST_BODY.split("\n\n")
      .map((paragraph) => `<p>${paragraph}</p>`)
      .join(""),
    brandingEnabled: false,
    selection: {
      memberIds: [],
      parentIds: [],
      coachIds: [E4D_TEST_COACH_ID],
      groupIds: [],
      programIds: [],
      includeLinkedGuardians: false,
    },
    attachmentCount: 0,
    eligibleRecipientCount: 1,
    recipientEmail: E4D_TEST_RECIPIENT,
    sourceKind: "coach",
    coachId: E4D_TEST_COACH_ID,
    activeJobCount: 0,
    fromAddress: E4D_TEST_FROM_ADDRESS,
    verifiedDomain: "mail.a-basa.com",
    ...overrides,
  };
}

function authorisedJob(overrides: Partial<E4DJobSnapshot> = {}): E4DJobSnapshot {
  return {
    jobId: "job-e4d",
    clubId: E4D_TEST_CLUB_ID,
    status: "claimed",
    attemptCount: 1,
    recipientEmail: E4D_TEST_RECIPIENT,
    sourceKind: "coach",
    coachId: E4D_TEST_COACH_ID,
    subject: E4D_TEST_SUBJECT,
    text: E4D_TEST_BODY,
    html: E4D_TEST_BODY.split("\n\n")
      .map((paragraph) => `<p>${paragraph}</p>`)
      .join(""),
    fromDisplayName: "ABASA",
    fromAddress: E4D_TEST_FROM_ADDRESS,
    replyTo: null,
    category: "operational",
    replyMode: "no_reply",
    brandingEnabled: false,
    selection: {
      memberIds: [],
      parentIds: [],
      coachIds: [E4D_TEST_COACH_ID],
      groupIds: [],
      programIds: [],
      includeLinkedGuardians: false,
    },
    attachmentCount: 0,
    eligibleRecipientCount: 1,
    activeJobCount: 1,
    providerMessageId: null,
    ...overrides,
  };
}

function memoryStore(
  job: E4DJobSnapshot,
  options?: {
    sendingEnabled?: boolean;
    fromAddress?: string | null;
    domain?: string | null;
  }
) {
  const state = {
    claims: 0,
    sendsBlocked: false,
    submitted: [] as string[],
    reconciled: [] as string[],
    claimed: false,
  };
  const store: E4DStore = {
    async readControls() {
      return {
        sendingEnabled: options?.sendingEnabled ?? true,
        fromAddress:
          options?.fromAddress === undefined ? E4D_TEST_FROM_ADDRESS : options.fromAddress,
        verifiedDomain: options?.domain === undefined ? "mail.a-basa.com" : options.domain,
      };
    },
    async claimAuthorisedJob() {
      state.claims += 1;
      if (state.claimed) {
        return { ok: false, code: "already_attempted" };
      }
      state.claimed = true;
      return { ok: true, job };
    },
    async revalidate() {
      return { eligible: true };
    },
    async markSubmitted(_jobId, providerMessageId) {
      state.submitted.push(providerMessageId);
    },
    async markReconcile(_jobId, code, providerMessageId) {
      state.reconciled.push(providerMessageId ? `${code}:${providerMessageId}` : code);
    },
  };
  return { store, state };
}

function mockProvider(send: (message: { idempotencyKey: string; to: string }) => Promise<string>) {
  const calls: Array<{ idempotencyKey: string; to: string }> = [];
  const provider = {
    ...createResendCommunicationsAdapter({
      sendingEnabled: true,
      apiKey: "test-key",
      verifiedDomain: "mail.a-basa.com",
      fetchImpl: async () => {
        throw new Error("real Resend request");
      },
    }),
    async sendSingle(message: { idempotencyKey: string; to: string }) {
      calls.push({ idempotencyKey: message.idempotencyKey, to: message.to });
      const providerMessageId = await send(message);
      return { provider: "resend" as const, providerMessageId, accepted: true as const };
    },
  };
  return { provider, calls };
}

const directory = {
  clubId: E4D_TEST_CLUB_ID,
  members: [
    {
      id: 2,
      clubId: E4D_TEST_CLUB_ID,
      firstName: "Vesna",
      lastName: "Test",
      email: E4D_TEST_RECIPIENT,
      active: true,
    },
  ],
  parents: [
    {
      id: 11,
      clubId: E4D_TEST_CLUB_ID,
      firstName: "Vesna",
      lastName: "Test",
      email: E4D_TEST_RECIPIENT,
    },
  ],
  coaches: [
    {
      id: E4D_TEST_COACH_ID,
      clubId: E4D_TEST_CLUB_ID,
      firstName: "Vesna",
      lastName: "Test",
      email: E4D_TEST_RECIPIENT,
      active: true,
    },
  ],
  groups: [],
  programs: [],
  memberships: [],
  guardians: [{ memberId: 2, parentId: 11 }],
  suppressions: [],
  preferences: [],
};

async function main() {
  await pass("authorised coach selection resolves exactly one recipient", () => {
    const resolved = resolveCommunicationRecipients({
      clubId: E4D_TEST_CLUB_ID,
      category: "operational",
      replyMode: "no_reply",
      selection: {
        memberIds: [],
        parentIds: [],
        coachIds: [E4D_TEST_COACH_ID],
        groupIds: [],
        programIds: [],
        includeLinkedGuardians: false,
      },
      directory,
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;
    assert.equal(resolved.preview.uniqueEligibleCount, 1);
    assert.equal(resolved.preview.recipients[0]?.emailNormalized, E4D_TEST_RECIPIENT);
    assert.equal(resolved.preview.recipients[0]?.sourceKind, "coach");
  });

  await pass("multiple roles with the same address deduplicate to one recipient", () => {
    const resolved = resolveCommunicationRecipients({
      clubId: E4D_TEST_CLUB_ID,
      category: "operational",
      replyMode: "no_reply",
      selection: {
        memberIds: [2],
        parentIds: [11],
        coachIds: [E4D_TEST_COACH_ID],
        groupIds: [],
        programIds: [],
        includeLinkedGuardians: false,
      },
      directory,
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;
    assert.equal(resolved.preview.uniqueEligibleCount, 1);
    assert.equal(
      validateE4DJobSnapshot(
        authorisedJob({
          selection: {
            memberIds: [2],
            parentIds: [11],
            coachIds: [E4D_TEST_COACH_ID],
            groupIds: [],
            programIds: [],
            includeLinkedGuardians: false,
          },
        })
      ).ok,
      false
    );
  });

  await pass("linked guardians stay excluded when the flag is false", () => {
    const resolved = resolveCommunicationRecipients({
      clubId: E4D_TEST_CLUB_ID,
      category: "operational",
      replyMode: "no_reply",
      selection: {
        memberIds: [2],
        parentIds: [],
        coachIds: [],
        groupIds: [],
        programIds: [],
        includeLinkedGuardians: false,
      },
      directory: {
        ...directory,
        members: [{ ...directory.members[0], email: "member@example.test" }],
        parents: [{ ...directory.parents[0], email: "guardian@example.test" }],
      },
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;
    assert.equal(
      resolved.preview.recipients.some((row) => row.sourceKind === "parent"),
      false
    );
  });

  await pass("validation rejects another address, extra recipients, and unrelated jobs", () => {
    assert.deepEqual(validateE4DJobSnapshot(authorisedJob()), { ok: true });
    assert.equal(
      validateE4DJobSnapshot(authorisedJob({ recipientEmail: "other@example.test" })).ok,
      false
    );
    assert.equal(validateE4DJobSnapshot(authorisedJob({ eligibleRecipientCount: 2 })).ok, false);
    assert.equal(validateE4DJobSnapshot(authorisedJob({ activeJobCount: 2 })).ok, false);
    assert.equal(validateE4DJobSnapshot(authorisedJob({ attachmentCount: 1 })).ok, false);
    assert.equal(
      validateE4DJobSnapshot(authorisedJob({ html: "<p>Different HTML body.</p>" })).ok,
      false
    );
  });

  await pass("approved campaign confirm snapshot is accepted", () => {
    assert.deepEqual(validateE4DConfirmSnapshot(authorisedConfirm()), { ok: true });
  });

  await pass("unapproved campaigns, extra recipients, and branding are rejected", () => {
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ draftId: "11111111-1111-4111-8111-111111111111" })).ok,
      false
    );
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ campaignId: "22222222-2222-4222-8222-222222222222" })).ok,
      false
    );
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ eligibleRecipientCount: 2 })).ok,
      false
    );
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ brandingEnabled: true })).ok,
      false
    );
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ fromAddress: null, verifiedDomain: null })).ok,
      false
    );
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ activeJobCount: 1 })).ok,
      false
    );
    assert.equal(
      validateE4DConfirmSnapshot(authorisedConfirm({ status: "queued" })).ok,
      false
    );
  });

  await pass("closed database gate does not claim or send through the E4D flag", async () => {
    const { provider, calls } = mockProvider(async () => "re_should_not_send");
    const { store, state } = memoryStore(authorisedJob());
    const result = await processE4DControlledTest({
      provider,
      store,
      workerId: "e4d-controlled-test",
      sendingEnabled: false,
    });
    assert.equal(COMMUNICATIONS_SENDING_ENABLED, true);
    assert.equal(E4D_CONTROLLED_ACTIVATION_ENABLED, true);
    assert.equal(isCommunicationsSendingEnabled(true), true);
    assert.equal(isCommunicationsSendingEnabled(false), false);
    assert.equal(isE4DControlledActivationEnabled(false), false);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.code, "sending_disabled");
    assert.equal(calls.length, 0);
    assert.equal(state.claims, 0);
  });

  await pass("closed E4D provider does not send and general provider stays closed", async () => {
    const general = getCommunicationsProvider({
      sendingEnabled: false,
      apiKey: "test-key",
      verifiedDomain: "mail.a-basa.com",
    });
    const e4d = getE4DCommunicationsProvider({
      sendingEnabled: false,
      apiKey: "test-key",
      verifiedDomain: "mail.a-basa.com",
    });
    await assert.rejects(() =>
      general.sendSingle({
        idempotencyKey: "general",
        fromDisplayName: "ABASA",
        fromAddress: E4D_TEST_FROM_ADDRESS,
        to: E4D_TEST_RECIPIENT,
        subject: E4D_TEST_SUBJECT,
        html: "<p>Test</p>",
        text: E4D_TEST_BODY,
      })
    );
    await assert.rejects(() =>
      e4d.sendSingle({
        idempotencyKey: E4D_TEST_IDEMPOTENCY_KEY,
        fromDisplayName: "ABASA",
        fromAddress: E4D_TEST_FROM_ADDRESS,
        to: E4D_TEST_RECIPIENT,
        subject: E4D_TEST_SUBJECT,
        html: "<p>Test</p>",
        text: E4D_TEST_BODY,
      })
    );
  });

  await pass("closed database gate does not claim or send", async () => {
    const { provider, calls } = mockProvider(async () => "re_should_not_send");
    const { store, state } = memoryStore(authorisedJob(), { sendingEnabled: false });
    const result = await executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.code, "sending_disabled");
    assert.equal(calls.length, 0);
    assert.equal(state.claims, 0);
  });

  await pass("missing sender configuration does not send", async () => {
    const { provider, calls } = mockProvider(async () => "re_should_not_send");
    const { store, state } = memoryStore(authorisedJob(), {
      fromAddress: null,
      domain: null,
    });
    const result = await executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "sender_not_configured");
    assert.equal(calls.length, 0);
    assert.equal(state.claims, 0);
  });

  await pass("one authorised job makes a single provider attempt", async () => {
    const { provider, calls } = mockProvider(async (message) => {
      assert.equal(message.to, E4D_TEST_RECIPIENT);
      assert.equal(message.idempotencyKey, E4D_TEST_IDEMPOTENCY_KEY);
      return "re_e4d_1";
    });
    const { store, state } = memoryStore(authorisedJob());
    const first = await executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    const second = await executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.providerAccepted, true);
      assert.equal(first.deliveryProven, false);
      assert.equal(first.providerMessageId, "re_e4d_1");
    }
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.code, "already_attempted");
    assert.equal(calls.length, 1);
    assert.deepEqual(state.submitted, ["re_e4d_1"]);
    assert.equal(state.reconciled.length, 0);
  });

  await pass("concurrent claim protection allows only one send", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    const { provider, calls } = mockProvider(async () => {
      await gate;
      return "re_e4d_concurrent";
    });
    const { store } = memoryStore(authorisedJob());
    const first = executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    const second = executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    release?.();
    const results = await Promise.all([first, second]);
    assert.equal(calls.length, 1);
    assert.equal(results.filter((result) => result.ok).length, 1);
    assert.equal(
      results.some((result) => !result.ok && result.code === "already_attempted"),
      true
    );
  });

  await pass("timeout and unknown outcomes reconcile and do not retry", async () => {
    for (const message of ["provider timeout", "unknown outcome"]) {
      const { provider, calls } = mockProvider(async () => {
        throw new Error(message);
      });
      const { store, state } = memoryStore(authorisedJob());
      const result = await executeE4DAuthorisedSend({
        provider,
        store,
        workerId: "e4d-controlled-test",
      });
      const retry = await executeE4DAuthorisedSend({
        provider,
        store,
        workerId: "e4d-controlled-test",
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "reconcile");
      assert.equal(retry.ok, false);
      assert.equal(calls.length, 1);
      assert.equal(state.submitted.length, 0);
      assert.equal(state.reconciled.length, 1);
    }
  });

  await pass("accepted send keeps the provider id if completion fails", async () => {
    const { provider, calls } = mockProvider(async () => "re_e4d_persist");
    const { store, state } = memoryStore(authorisedJob());
    store.markSubmitted = async () => {
      throw new Error("complete failed");
    };
    const result = await executeE4DAuthorisedSend({
      provider,
      store,
      workerId: "e4d-controlled-test",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "reconcile");
    assert.equal(calls.length, 1);
    assert.deepEqual(state.reconciled, ["submit_persist_failed:re_e4d_persist"]);
  });

  await pass("webhook correlates the accepted provider message id", async () => {
    const secret = Buffer.from("e4d-webhook-secret").toString("base64");
    const payload = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "re_e4d_1" },
    });
    const id = "evt_e4d";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", Buffer.from(secret, "base64"))
      .update(`${id}.${timestamp}.${payload}`)
      .digest("base64");
    let status = "sent";
    const result = await processResendWebhook({
      provider: createResendCommunicationsAdapter({
        sendingEnabled: false,
        apiKey: null,
        verifiedDomain: "mail.a-basa.com",
      }),
      payload,
      headers: {
        "svix-id": id,
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
      secret: `whsec_${secret}`,
      async findMessageByProviderId(providerMessageId) {
        if (providerMessageId !== "re_e4d_1") return null;
        return {
          id: "msg-e4d",
          clubId: E4D_TEST_CLUB_ID,
          status: "sent",
          providerMessageId,
          recipientEmail: E4D_TEST_RECIPIENT,
        };
      },
      async hasEvent() {
        return false;
      },
      async recordEvent() {},
      async updateStatus(_messageId, next) {
        status = next;
      },
      async suppress() {},
    });
    assert.equal(result.ok, true);
    assert.equal(status, "delivered");
  });

  await pass("sources keep gates closed, require worker auth, and avoid batch claim", () => {
    const route = source("app/api/communications/e4d-controlled-test/route.ts");
    const processor = source("lib/communications/e4d-controlled-test.ts");
    const migration = source(
      "supabase/migrations/20261230180000_communications_e4d_controlled_test_v1.sql"
    );
    const activation = source(
      "supabase/migrations/20261230220000_communications_e4d_controlled_activation_v1.sql"
    );
    const confirmAction = source("app/dashboard/communications/_lib/delivery-actions.ts");
    const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
    const batch = source("app/api/communications/process-queue/route.ts");
    assert.equal(COMMUNICATIONS_SENDING_ENABLED, true);
    assert.equal(E4D_CONTROLLED_ACTIVATION_ENABLED, true);
    assert.equal(isCommunicationsSendingEnabled(true), true);
    assert.equal(isCommunicationsSendingEnabled(false), false);
    assert.equal(isE4DControlledActivationEnabled(false), false);
    assert.equal(isE4DControlledActivationEnabled(true), false);
    assert.match(
      source("lib/communications/sending-gate.ts"),
      /export const COMMUNICATIONS_SENDING_ENABLED = true/
    );
    assert.match(
      source("lib/communications/sending-gate.ts"),
      /export const E4D_CONTROLLED_ACTIVATION_ENABLED = true/
    );
    const worker = source("lib/communications/e4d-worker-run.ts");
    assert.match(route, /COMMUNICATIONS_WORKER_SECRET/);
    assert.match(route, /if \(!secret\) return false/);
    assert.match(route, /status: 401/);
    assert.match(route, /runE4DControlledTestWorker/);
    assert.match(worker, /processE4DControlledTest/);
    assert.match(worker, /getE4DCommunicationsProvider/);
    assert.doesNotMatch(route, /executeE4DAuthorisedSend/);
    assert.match(worker, /claim_communication_e4d_test_job/);
    assert.doesNotMatch(route, /claim_communication_send_jobs/);
    assert.doesNotMatch(worker, /claim_communication_send_jobs/);
    assert.doesNotMatch(route, /process\.env\.COMMUNICATIONS_SENDING_ENABLED/);
    assert.doesNotMatch(processor, /process\.env\.COMMUNICATIONS_SENDING_ENABLED/);
    assert.match(processor, /E4D_TEST_IDEMPOTENCY_KEY/);
    assert.match(processor, /E4D_TEST_CAMPAIGN_ID/);
    assert.match(processor, /E4D_TEST_DRAFT_ID/);
    assert.match(migration, /PREPARED ONLY/);
    assert.match(migration, /communication_e4d_job_reserved/);
    assert.doesNotMatch(migration, /sending_enabled\s*=\s*true/);
    assert.match(activation, /PREPARED ONLY/);
    assert.match(activation, /e4d_only_confirm boolean not null default false/);
    assert.match(activation, /confirm_communication_e4d_campaign_send/);
    assert.match(activation, /prepare_communication_campaign/);
    assert.match(activation, /e4d_unexpected_queue/);
    const draftLock = activation.indexOf(
      "from public.communication_drafts\n  where id = p_draft_id\n  for update;"
    );
    const coachLock = activation.indexOf(
      "from public.coaches\n  where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid\n  for no key update;"
    );
    assert.ok(draftLock >= 0 && coachLock > draftLock);
    assert.doesNotMatch(
      activation,
      /where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid\s+for update;/
    );
    assert.match(activation, /not_found/);
    assert.doesNotMatch(activation, /sending_enabled\s*=\s*true/);
    assert.doesNotMatch(activation, /e4d_only_confirm\s*=\s*true/);
    assert.match(confirmAction, /rpc\("confirm_communication_campaign_send"/);
    assert.doesNotMatch(confirmAction, /rpc\("confirm_communication_e4d_campaign_send"/);
    assert.match(confirmAction, /isHistoricalE4DDraft/);
    assert.match(confirmAction, /COMMUNICATIONS_SENDING_ENABLED/);
    assert.doesNotMatch(compose, /E4D_TEST_DRAFT_ID/);
    assert.match(compose, /ConfirmDialog/);
    const batchWorker = source("lib/communications/queue-worker.ts");
    assert.match(batch, /runCommunicationsQueueWorker/);
    assert.match(batchWorker, /isCommunicationsSendingEnabled/);
    assert.doesNotMatch(batch, /isE4DControlledActivationEnabled/);
    assert.doesNotMatch(batchWorker, /isE4DControlledActivationEnabled/);
    assert.doesNotMatch(batch, /getE4DCommunicationsProvider/);
    assert.doesNotMatch(batchWorker, /getE4DCommunicationsProvider/);
    assert.doesNotMatch(processor, /grvomwpejsgokxcandkr/);
    assert.doesNotMatch(route, /grvomwpejsgokxcandkr/);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
