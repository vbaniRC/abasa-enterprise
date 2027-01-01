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
  type RecipientDirectory,
} from "@/app/dashboard/communications/_lib/recipients";
import { memberComposeSelection } from "@/app/dashboard/communications/_lib/member-compose-shortcut";
import { buildCommunicationBrandingFooter } from "@/lib/communications/branding";
import { buildPersonalizedSnapshot } from "@/lib/communications/snapshot";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const CLUB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function directory(): RecipientDirectory {
  return {
    clubId: CLUB,
    members: [
      {
        id: 6,
        clubId: CLUB,
        firstName: "Paola",
        lastName: "Member",
        email: "paola@example.test",
        active: true,
      },
      {
        id: 7,
        clubId: CLUB,
        firstName: "Solo",
        lastName: "Member",
        email: "solo@example.test",
        active: true,
      },
      {
        id: 8,
        clubId: CLUB,
        firstName: "Shared",
        lastName: "One",
        email: "shared@example.test",
        active: true,
      },
      {
        id: 9,
        clubId: CLUB,
        firstName: "Shared",
        lastName: "Two",
        email: "shared@example.test",
        active: true,
      },
    ],
    parents: [
      {
        id: 10,
        clubId: CLUB,
        firstName: "Robert",
        lastName: "Parent",
        email: "robert@example.test",
      },
      {
        id: 11,
        clubId: CLUB,
        firstName: "Vesna",
        lastName: "Parent",
        email: "vesna@example.test",
      },
      {
        id: 12,
        clubId: CLUB,
        firstName: "Only",
        lastName: "Parent",
        email: "only@example.test",
      },
      {
        id: 99,
        clubId: OTHER,
        firstName: "Other",
        lastName: "Club",
        email: "other-parent@example.test",
      },
    ],
    coaches: [],
    groups: [],
    programs: [],
    memberships: [],
    guardians: [
      { memberId: 6, parentId: 10 },
      { memberId: 6, parentId: 11 },
      { memberId: 7, parentId: 12 },
      { memberId: 8, parentId: 10 },
      { memberId: 9, parentId: 11 },
    ],
    preferences: [],
    suppressions: [],
  };
}

function resolveSelection(selection: unknown) {
  return resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "reply_enabled",
    selection: parseRecipientSelection(selection),
    directory: directory(),
  });
}

pass("member with two linked parents and no selection keeps the Guardian fallback", () => {
  const result = resolveSelection({
    memberIds: [6],
    includeLinkedGuardians: false,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const recipient = result.preview.recipients[0];
  const values = personalizationValuesForRecipient(recipient, "Club A");
  assert.equal(result.preview.recipients.length, 1);
  assert.equal(recipient.parentId, null);
  assert.equal(values.parent_first_name, "Guardian");
  assert.equal(values.parent_last_name, "");
  assert.equal(result.preview.personalizationParents.length, 2);
});

pass("explicit linked parent resolves first and last name without adding a recipient", () => {
  const result = resolveSelection({
    memberIds: [6],
    includeLinkedGuardians: false,
    personalizationParentId: 10,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.preview.uniqueEligibleCount, 1);
  assert.equal(result.preview.recipients.length, 1);
  assert.equal(result.preview.recipients[0]?.sourceKind, "member");
  assert.equal(result.preview.recipients[0]?.parentId, null);
  assert.equal(result.preview.recipients[0]?.emailNormalized, "paola@example.test");
  const values = personalizationValuesForRecipient(result.preview.recipients[0], "Club A");
  assert.equal(
    renderRecipientPlaceholders("{{parent_first_name}} {{parent_last_name}}", values),
    "Robert Parent"
  );
});

pass("members shortcut stays one member when a personalization parent is selected", () => {
  const selection = {
    ...memberComposeSelection(6),
    personalizationParentId: 11,
  };
  const result = resolveSelection(selection);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(selection.includeLinkedGuardians, false);
  assert.equal(result.preview.recipients.length, 1);
  assert.equal(result.preview.recipients.some((row) => row.sourceKind === "parent"), false);
  const values = personalizationValuesForRecipient(result.preview.recipients[0], "Club A");
  assert.equal(values.parent_first_name, "Vesna");
  assert.equal(values.parent_last_name, "Parent");
});

pass("exactly one linked parent can resolve without an explicit selection", () => {
  const result = resolveSelection({
    memberIds: [7],
    includeLinkedGuardians: false,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const values = personalizationValuesForRecipient(result.preview.recipients[0], "Club A");
  assert.equal(values.parent_first_name, "Only");
  assert.equal(values.parent_last_name, "Parent");
  assert.equal(result.preview.recipients.length, 1);
});

pass("cross-club, stale, and unlinked parent ids are rejected", () => {
  for (const personalizationParentId of [99, 12, 404]) {
    const result = resolveSelection({
      memberIds: [6],
      includeLinkedGuardians: false,
      personalizationParentId,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.code, "invalid_personalization_parent");
  }
});

pass("parent recipient personalization stays tied to the parent recipient", () => {
  const result = resolveSelection({
    parentIds: [10],
    includeLinkedGuardians: false,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const values = personalizationValuesForRecipient(result.preview.recipients[0], "Club A");
  assert.equal(values.parent_first_name, "Robert");
  assert.equal(values.parent_last_name, "Parent");
});

pass("shared member addresses do not receive a personalization parent name", () => {
  const result = resolveSelection({
    memberIds: [8, 9],
    includeLinkedGuardians: false,
    personalizationParentId: 10,
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.code, "invalid_personalization_parent");

  const shared = resolveSelection({
    memberIds: [8, 9],
    includeLinkedGuardians: false,
  });
  assert.equal(shared.ok, true);
  if (!shared.ok) return;
  const eligible = shared.preview.recipients.find((row) => row.classification === "eligible");
  assert.ok(eligible);
  const values = personalizationValuesForRecipient(eligible!, "Club A");
  assert.equal(values.parent_first_name, "Guardian");
  assert.equal(values.member_first_name, "Member");
});

pass("draft selection parsing preserves the personalization parent id", () => {
  const parsed = parseRecipientSelection({
    memberIds: [6],
    includeLinkedGuardians: false,
    personalizationParentId: 10,
  });
  assert.equal(parsed.personalizationParentId, 10);
  assert.deepEqual(parsed.parentIds, []);
  const legacy = parseRecipientSelection({
    memberIds: [6],
    includeLinkedGuardians: false,
  });
  assert.equal(legacy.personalizationParentId, null);
});

pass("preview HTML and plain text use the same resolved parent names", () => {
  const result = resolveSelection({
    memberIds: [6],
    includeLinkedGuardians: false,
    personalizationParentId: 10,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const snapshot = buildPersonalizedSnapshot({
    subject: "Hello {{parent_first_name}}",
    htmlBody: "<p>Tvoj tata {{parent_first_name}} {{parent_last_name}}</p>",
    recipient: result.preview.recipients[0],
    branding: {
      clubName: "Club A",
      displayName: "Club A",
      officialEmail: "office-a@example.test",
      logoUrl: "https://cdn.example.test/logo.png",
      brandingEnabled: true,
    },
    brandingEnabled: true,
  });
  assert.equal(snapshot.subject, "Hello Robert");
  assert.match(snapshot.html, /Tvoj tata Robert Parent/);
  assert.match(snapshot.text, /Tvoj tata Robert Parent/);
  assert.doesNotMatch(snapshot.html, /\{\{/);
  assert.doesNotMatch(snapshot.text, /\{\{/);
  assert.doesNotMatch(snapshot.html, /Guardian/);
});

pass("branding enabled includes a safe logo, name, and official email", () => {
  const footer = buildCommunicationBrandingFooter({
    displayName: "Club A",
    officialEmail: "office-a@example.test",
    logoUrl: "https://cdn.example.test/logo.png",
    brandingEnabled: true,
  });
  assert.match(footer.html, /<img src="https:\/\/cdn.example.test\/logo.png"/);
  assert.match(footer.html, /alt="Club A"/);
  assert.match(footer.html, /width="64"/);
  assert.match(footer.html, /Club A/);
  assert.match(footer.html, /office-a@example.test/);
  assert.equal(footer.text, "Club A\noffice-a@example.test");
  assert.doesNotMatch(footer.text, /<img/);
});

pass("branding disabled omits the optional footer", () => {
  const footer = buildCommunicationBrandingFooter({
    displayName: "Club A",
    officialEmail: "office-a@example.test",
    logoUrl: "https://cdn.example.test/logo.png",
    brandingEnabled: false,
  });
  assert.equal(footer.html, "");
  assert.equal(footer.text, "");
});

pass("missing or invalid official email is omitted from the footer", () => {
  for (const officialEmail of [null, "", "not-an-email", "office-a@"]) {
    const footer = buildCommunicationBrandingFooter({
      displayName: "Club A",
      officialEmail,
      logoUrl: "https://cdn.example.test/logo.png",
      brandingEnabled: true,
    });
    assert.match(footer.html, /Club A/);
    assert.doesNotMatch(footer.html, /not-an-email|office-a@/);
    assert.equal(footer.text, "Club A");
  }
});

pass("missing or invalid logo URLs fail gracefully", () => {
  for (const logoUrl of [null, "", "http://cdn.example.test/logo.png", "javascript:alert(1)", "https://user:pass@cdn.example.test/logo.png"]) {
    const footer = buildCommunicationBrandingFooter({
      displayName: "Club A",
      officialEmail: "office-a@example.test",
      logoUrl,
      brandingEnabled: true,
    });
    assert.doesNotMatch(footer.html, /<img/);
    assert.match(footer.html, /Club A/);
    assert.match(footer.html, /office-a@example.test/);
  }
});

pass("preview and snapshot branding use the shared footer helper", () => {
  const preview = source("app/dashboard/communications/_components/EmailPreview.tsx");
  const snapshot = source("lib/communications/snapshot.ts");
  const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
  const migration = source(
    "supabase/migrations/20270101133000_communications_m11_parent_personalization_branding_v1.sql"
  );
  assert.match(preview, /buildCommunicationBrandingFooter/);
  assert.match(snapshot, /buildCommunicationBrandingFooter/);
  assert.match(compose, /personalizeUsingParent/);
  assert.match(compose, /personalizationParentId/);
  assert.match(compose, /clearStalePersonalizationParent\(selection\.personalizationParentId/);
  assert.match(compose, /personalizationParentId !== submittedParentId/);
  assert.match(compose, /invalid_personalization_parent/);
  assert.match(compose, /personalizeParentCleared/);
  assert.match(migration, /PREPARED ONLY/);
  assert.match(migration, /confirm_communication_campaign_send_unrestricted/);
  assert.match(migration, /personalizationParentId/);
  assert.match(migration, /communication_branding_html/);
  assert.match(migration, /v_official_email/);
  assert.match(migration, /c\.sluzbeni_email/);
  assert.doesNotMatch(migration, /communication_branding_html\([\s\S]*reply_to_candidate/);
  assert.match(migration, /9223372036854775807/);
  assert.match(migration, /jsonb_typeof\(p_selection->'personalizationParentId'\) <> 'null'/);
  assert.match(migration, /revoke all on function public\.confirm_communication_campaign_send_unrestricted/);
  assert.doesNotMatch(migration, /confirm_communication_campaign_send\(/);
});
