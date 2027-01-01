import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { composeFromMemberHref } from "@/app/dashboard/communications/_lib/emailing-navigation";
import {
  memberComposeSelection,
  memberComposeSelectionIsIsolated,
  parseMemberComposeId,
} from "@/app/dashboard/communications/_lib/member-compose-shortcut";
import {
  resolveCommunicationRecipients,
  type RecipientDirectory,
} from "@/app/dashboard/communications/_lib/recipients";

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
        id: 11,
        clubId: CLUB,
        firstName: "Ana",
        lastName: "Anic",
        email: "ana@example.test",
        active: true,
      },
      {
        id: 12,
        clubId: CLUB,
        firstName: "Boris",
        lastName: "Boric",
        email: null,
        active: true,
      },
      {
        id: 13,
        clubId: CLUB,
        firstName: "Cvita",
        lastName: "Cvic",
        email: "not-an-email",
        active: true,
      },
      {
        id: 21,
        clubId: OTHER,
        firstName: "Other",
        lastName: "Club",
        email: "other@example.test",
        active: true,
      },
    ],
    parents: [
      {
        id: 31,
        clubId: CLUB,
        firstName: "Guardian",
        lastName: "One",
        email: "guardian@example.test",
      },
    ],
    coaches: [],
    groups: [],
    programs: [],
    memberships: [],
    guardians: [{ memberId: 11, parentId: 31 }],
    preferences: [],
    suppressions: [],
  };
}

pass("member shortcut accepts only a positive member id", () => {
  assert.equal(parseMemberComposeId("11"), 11);
  assert.equal(parseMemberComposeId(["12"]), 12);
  assert.equal(parseMemberComposeId("0"), null);
  assert.equal(parseMemberComposeId("-4"), null);
  assert.equal(parseMemberComposeId("11.5"), null);
  assert.equal(parseMemberComposeId("ana@example.test"), null);
  assert.equal(parseMemberComposeId("11&email=ana@example.test"), null);
  assert.equal(composeFromMemberHref(11), "/dashboard/communications/emailing/compose?member=11");
  assert.doesNotMatch(composeFromMemberHref(11), /@/);
});

pass("member shortcut selects exactly one member and does not add guardians", () => {
  const selection = memberComposeSelection(11);
  assert.equal(memberComposeSelectionIsIsolated(selection, 11), true);
  const resolved = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "reply_enabled",
    selection,
    directory: directory(),
  });
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;
  assert.equal(resolved.preview.recipients.length, 1);
  assert.equal(resolved.preview.recipients[0]?.memberId, 11);
  assert.equal(resolved.preview.recipients[0]?.emailNormalized, "ana@example.test");
  assert.equal(resolved.preview.uniqueEligibleCount, 1);
  assert.equal(
    resolved.preview.recipients.some((row) => row.sourceKind === "parent"),
    false
  );
});

pass("missing and invalid member emails stay ineligible and are not replaced", () => {
  for (const memberId of [12, 13]) {
    const resolved = resolveCommunicationRecipients({
      clubId: CLUB,
      category: "operational",
      replyMode: "reply_enabled",
      selection: memberComposeSelection(memberId),
      directory: directory(),
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok) return;
    assert.equal(resolved.preview.uniqueEligibleCount, 0);
    assert.equal(resolved.preview.recipients.length, 1);
    assert.equal(resolved.preview.recipients[0]?.memberId, memberId);
    assert.equal(
      resolved.preview.recipients[0]?.classification,
      memberId === 12 ? "missing_email" : "invalid_email"
    );
  }
});

pass("cross-club and stale member ids fail closed", () => {
  const crossClub = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "reply_enabled",
    selection: memberComposeSelection(21),
    directory: directory(),
  });
  assert.equal(crossClub.ok, false);
  if (crossClub.ok) return;
  assert.equal(crossClub.code, "cross_club");

  const stale = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "reply_enabled",
    selection: memberComposeSelection(99),
    directory: directory(),
  });
  assert.equal(stale.ok, false);
});

pass("Members Send Email reuses Compose and does not send", () => {
  const menu = source("app/dashboard/members/_components/MemberActionsMenu.tsx");
  const page = source("app/dashboard/communications/emailing/compose/page.tsx");
  const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
  const server = source(
    "app/dashboard/communications/_lib/member-compose-shortcut-server.ts"
  );
  const notice = source(
    "app/dashboard/communications/_components/MemberComposeShortcutNotice.tsx"
  );

  assert.match(menu, /Send Email/);
  assert.match(menu, /composeFromMemberHref\(memberId\)/);
  assert.match(menu, /Edit member/);
  assert.match(menu, /Payments/);
  assert.match(menu, /Notifications/);
  assert.match(menu, /MemberAssignCoachAction/);
  assert.doesNotMatch(menu, /confirmCommunicationSendAction/);
  assert.doesNotMatch(menu, /resend-adapter/);

  assert.match(page, /requireCommunicationsManager/);
  assert.match(page, /resolveMemberComposeShortcut/);
  assert.match(page, /"selection" in memberShortcut/);
  assert.match(page, /memberShortcut && "selection" in memberShortcut\s*\?\s*null/);
  assert.doesNotMatch(page, /searchParams\?\.email/);
  assert.doesNotMatch(page, /confirmCommunicationSendAction/);

  assert.match(server, /requireCommunicationsManager/);
  assert.match(server, /previewCommunicationRecipients/);
  assert.match(server, /includeLinkedGuardians|memberComposeSelection/);
  assert.match(server, /missing_email/);
  assert.match(server, /invalid_email/);
  assert.doesNotMatch(server, /resend-adapter/);
  assert.doesNotMatch(server, /confirm_communication_campaign_send/);

  assert.match(compose, /draft\?\.recipientSelection \?\? initialSelection \?\? emptyRecipientSelection\(\)/);
  assert.match(compose, /membersShortcut\.displayName/);
  assert.match(compose, /membersShortcut\.email/);
  assert.match(compose, /memberComposeSelectionIsIsolated\(selection, membersShortcut\.memberId\)/);
  assert.match(compose, /confirmSending/);
  assert.match(compose, /ConfirmDialog/);
  assert.doesNotMatch(compose, /Send email/);

  assert.match(notice, /memberShortcutMissingEmail/);
  assert.match(notice, /abasa-communications-locale/);
  assert.match(notice, /resolveCommunicationsLocale/);
  assert.match(notice, /useSyncExternalStore/);
  assert.match(notice, /\/dashboard\/members/);
  assert.match(notice, /\/edit/);
  assert.doesNotMatch(notice, /confirmCommunicationSendAction/);
  assert.doesNotMatch(notice, /communicationsMessages\("en"\)/);
});

pass("normal Compose entry stays blank unless a draft or template is opened", () => {
  const page = source("app/dashboard/communications/emailing/compose/page.tsx");
  const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
  assert.match(page, /searchParams\?\.template/);
  assert.match(compose, /initialSelection = null/);
  assert.match(compose, /membersShortcut = null/);
  assert.match(compose, /startingTemplate\?\.subject/);
});
