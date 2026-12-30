import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  personalizationValuesForRecipient,
  renderRecipientPlaceholders,
} from "@/app/dashboard/communications/_lib/personalization";
import {
  parseRecipientSelection,
  resolveCommunicationRecipients,
  selectionContainsClientEmails,
  type RecipientDirectory,
} from "@/app/dashboard/communications/_lib/recipients";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";
import { validateCommunicationContent } from "@/app/dashboard/communications/_lib/validation";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const CLUB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GROUP_A = "11111111-1111-4111-8111-111111111111";
const GROUP_B = "22222222-2222-4222-8222-222222222222";
const PROGRAM_A = "33333333-3333-4333-8333-333333333333";
const PROGRAM_B = "44444444-4444-4444-8444-444444444444";
const COACH_A = "55555555-5555-4555-8555-555555555555";

function directory(overrides?: Partial<RecipientDirectory>): RecipientDirectory {
  return {
    clubId: CLUB,
    members: [
      {
        id: 1,
        clubId: CLUB,
        firstName: "Ana",
        lastName: "Anic",
        email: "Ana@Example.TEST",
        active: true,
      },
      {
        id: 2,
        clubId: CLUB,
        firstName: "Boris",
        lastName: "Boric",
        email: "shared@example.test",
        active: true,
      },
      {
        id: 3,
        clubId: CLUB,
        firstName: "Cvita",
        lastName: "Cvic",
        email: null,
        active: true,
      },
      {
        id: 4,
        clubId: CLUB,
        firstName: "Dina",
        lastName: "Dinic",
        email: "not-an-email",
        active: true,
      },
      {
        id: 5,
        clubId: CLUB,
        firstName: "Ema",
        lastName: "Emic",
        email: "ema@example.test",
        active: true,
      },
      {
        id: 9,
        clubId: OTHER,
        firstName: "Other",
        lastName: "Club",
        email: "other@example.test",
        active: true,
      },
    ],
    parents: [
      {
        id: 10,
        clubId: CLUB,
        firstName: "Ivana",
        lastName: "Anic",
        email: "shared@example.test",
      },
      {
        id: 11,
        clubId: CLUB,
        firstName: "Petar",
        lastName: "Anic",
        email: "petar@example.test",
      },
    ],
    coaches: [
      {
        id: COACH_A,
        clubId: CLUB,
        firstName: "Coach",
        lastName: "One",
        email: "coach@example.test",
        active: true,
      },
    ],
    groups: [
      { id: GROUP_A, clubId: CLUB, programId: PROGRAM_A, name: "U12" },
      { id: GROUP_B, clubId: CLUB, programId: PROGRAM_B, name: "U14" },
    ],
    programs: [
      { id: PROGRAM_A, clubId: CLUB, name: "Youth" },
      { id: PROGRAM_B, clubId: CLUB, name: "Juniors" },
    ],
    memberships: [
      { memberId: 2, groupId: GROUP_A },
      { memberId: 5, groupId: GROUP_B },
    ],
    guardians: [
      { memberId: 1, parentId: 10 },
      { memberId: 2, parentId: 10 },
      { memberId: 1, parentId: 11 },
    ],
    preferences: [
      {
        emailNormalized: "ana@example.test",
        operationalAllowed: true,
        financialAllowed: true,
        marketingAllowed: true,
      },
    ],
    suppressions: [
      {
        emailNormalized: "ema@example.test",
        reason: "unsubscribe",
        category: "marketing",
      },
      {
        emailNormalized: "coach@example.test",
        reason: "bounce",
        category: null,
      },
    ],
    ...overrides,
  };
}

pass("individual member, parent, and coach resolve from directory records", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "reply_enabled",
    selection: parseRecipientSelection({
      memberIds: [1],
      parentIds: [11],
      coachIds: [COACH_A],
      includeLinkedGuardians: false,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.preview.uniqueEligibleCount, 3);
  assert.equal(
    result.preview.recipients.find((row) => row.memberId === 1)?.emailNormalized,
    "ana@example.test"
  );
});

pass("groups and programs expand active members and linked guardians", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      groupIds: [GROUP_A],
      programIds: [PROGRAM_B],
      includeLinkedGuardians: true,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const emails = result.preview.recipients
    .filter((row) => row.classification === "eligible")
    .map((row) => row.emailNormalized);
  assert.ok(emails.includes("shared@example.test"));
  assert.ok(emails.includes("ema@example.test"));
});

pass("shared guardian addresses collapse to one eligible recipient", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "reply_enabled",
    selection: parseRecipientSelection({
      memberIds: [2],
      parentIds: [10],
      includeLinkedGuardians: false,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const shared = result.preview.recipients.filter(
    (row) => row.emailNormalized === "shared@example.test"
  );
  assert.equal(shared.filter((row) => row.classification === "eligible").length, 1);
  assert.equal(shared.filter((row) => row.classification === "duplicate").length, 1);
  const eligible = shared.find((row) => row.classification === "eligible");
  assert.ok((eligible?.relatedMemberIds.length ?? 0) >= 1);
});

pass("missing, invalid, suppressed, unsubscribed, and marketing consent are classified", () => {
  const missing = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({ memberIds: [3, 4], includeLinkedGuardians: false }),
    directory: directory(),
  });
  assert.equal(missing.ok, true);
  if (!missing.ok) return;
  assert.equal(
    missing.preview.recipients.find((row) => row.memberId === 3)?.classification,
    "missing_email"
  );
  assert.equal(
    missing.preview.recipients.find((row) => row.memberId === 4)?.classification,
    "invalid_email"
  );

  const marketing = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "marketing",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      memberIds: [1, 5],
      coachIds: [COACH_A],
      includeLinkedGuardians: false,
    }),
    directory: directory(),
  });
  assert.equal(marketing.ok, true);
  if (!marketing.ok) return;
  assert.equal(
    marketing.preview.recipients.find((row) => row.memberId === 1)?.classification,
    "eligible"
  );
  assert.equal(
    marketing.preview.recipients.find((row) => row.memberId === 5)?.classification,
    "unsubscribed"
  );
  assert.equal(
    marketing.preview.recipients.find((row) => row.coachId === COACH_A)?.classification,
    "suppressed"
  );

  const noConsent = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "marketing",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      memberIds: [2],
      includeLinkedGuardians: false,
    }),
    directory: directory(),
  });
  assert.equal(noConsent.ok, true);
  if (!noConsent.ok) return;
  assert.equal(noConsent.preview.recipients[0]?.classification, "preference");
});

pass("cross-tenant IDs are rejected and client emails are not authoritative", () => {
  const rejected = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({ memberIds: [9] }),
    directory: directory(),
  });
  assert.equal(rejected.ok, false);
  assert.equal(selectionContainsClientEmails({ memberIds: [1], email: "x@y.z" }), true);
  assert.equal(selectionContainsClientEmails({ memberIds: [1] }), false);
});

pass("explicitly selected parents keep every linked club member", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      parentIds: [10],
      includeLinkedGuardians: false,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const parent = result.preview.recipients.find((row) => row.parentId === 10);
  assert.deepEqual(parent?.relatedMemberIds, [1, 2]);
  assert.equal(parent?.sharedAddress, true);
});

pass("linked guardians stay scoped to the selected audience", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      memberIds: [1],
      includeLinkedGuardians: true,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const parent = result.preview.recipients.find((row) => row.parentId === 10);
  assert.deepEqual(parent?.relatedMemberIds, [1]);
  assert.equal(parent?.sharedAddress, false);
});

pass("coach recipients are not treated as shared addresses", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      coachIds: [COACH_A],
      includeLinkedGuardians: false,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const coach = result.preview.recipients.find((row) => row.coachId === COACH_A);
  assert.equal(coach?.sharedAddress, false);
  assert.equal(coach?.relatedMemberIds.length, 0);
});

pass("shared-address personalization uses a neutral member fallback", () => {
  const result = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: parseRecipientSelection({
      parentIds: [10],
      includeLinkedGuardians: false,
    }),
    directory: directory({ suppressions: [] }),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const recipient = result.preview.recipients[0];
  const values = personalizationValuesForRecipient(recipient, "Club A");
  assert.equal(values.usedNeutralMemberFallback, true);
  assert.equal(
    renderRecipientPlaceholders("Hello {{member_first_name}}", values),
    "Hello Member"
  );
  assert.equal(
    renderRecipientPlaceholders("{{parent_first_name}}", values),
    "Ivana"
  );
  assert.equal(
    renderRecipientPlaceholders("{{club_name}} {{unknown}}", values),
    "{{club_name}} {{unknown}}"
  );
});

pass("compose validation sanitizes HTML and keeps drafts non-sending", () => {
  const validated = validateCommunicationContent({
    category: "financial",
    subject: "Invoice {{club_name}}",
    htmlBody: '<p>Pay</p><script>alert(1)</script>',
    brandingEnabled: true,
    requireName: false,
    requireSubject: false,
  });
  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  assert.doesNotMatch(validated.value.htmlBody, /script/i);
  assert.equal(sanitizeCommunicationHtml("<p>Safe</p>"), "<p>Safe</p>");
});

pass("E3 UI and actions stay manager gated, club scoped, and non-sending", () => {
  const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
  const picker = source("app/dashboard/communications/_components/RecipientPicker.tsx");
  const actions = source("app/dashboard/communications/_lib/compose-actions.ts");
  const page = source("app/dashboard/communications/emailing/compose/page.tsx");
  const migration = source(
    "supabase/migrations/20261230120000_communications_e3_compose_recipients_v1.sql"
  );
  const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");

  assert.match(page, /requireCommunicationsManager/);
  assert.match(actions, /requireCommunicationsManager/);
  assert.match(actions, /getMembersAdminClient/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.doesNotMatch(actions, /p_club_id/);
  assert.doesNotMatch(actions, /resend-adapter/);
  assert.doesNotMatch(actions, /api\.resend\.com/);
  assert.doesNotMatch(actions, /add_communication_recipient/);
  assert.match(compose, /noSendPhase/);
  assert.match(compose, /prepareCampaign/);
  assert.match(compose, /const savedId = await saveDraft\(\)/);
  assert.match(compose, /inspected\.sharedAddress/);
  assert.match(compose, /inspectSeq/);
  assert.doesNotMatch(compose, /Send email/);
  assert.match(compose, /confirmSending/);
  assert.match(compose, /disabled/);
  assert.match(actions, /loadPaged/);
  assert.match(actions, /\.order\("id", \{ ascending: true \}\)/);
  assert.match(actions, /replyToConfirmed/);
  assert.match(compose, /draft\?\.id !== result\.draftId/);
  assert.match(
    compose,
    /if \(!result\.ok \|\| !\("draftId" in result\) \|\| !result\.draftId\) \{[\s\S]*setDraftId\(result\.draftId\);[\s\S]*return null;/
  );
  assert.doesNotMatch(actions, /getCommunicationDraft/);
  assert.match(migration, /m\.club_id = v_club/);
  assert.match(picker, /searchCommunicationRecipients/);
  assert.match(workspace, /startBlank/);
  assert.match(migration, /prepare_communication_campaign/);
  assert.match(migration, /update_communication_compose/);
  assert.match(migration, /status', 'draft'/);
  assert.doesNotMatch(migration, /transition_communication_message_status/);
  assert.doesNotMatch(migration, /record_communication_delivery_event/);
  assert.match(migration, /PREPARED ONLY/);
});
