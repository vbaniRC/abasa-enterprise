import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";
import {
  personalizationPreviewIdentity,
  recipientPreviewInputsMatch,
  recipientSelectionActionLabel,
  shouldApplyInspectionResult,
} from "@/app/dashboard/communications/_lib/recipient-ux";
import {
  emptyRecipientSelection,
  resolveCommunicationRecipients,
  type RecipientDirectory,
  type RecipientSelection,
} from "@/app/dashboard/communications/_lib/recipients";
import { personalizationValuesForRecipient } from "@/app/dashboard/communications/_lib/personalization";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER_CLUB = "22222222-2222-4222-8222-222222222222";

function directory(overrides: Partial<RecipientDirectory> = {}): RecipientDirectory {
  return {
    clubId: CLUB,
    members: [
      {
        id: 1,
        clubId: CLUB,
        firstName: "Robert",
        lastName: "Crevatini",
        email: "shared@example.com",
        active: true,
      },
      {
        id: 2,
        clubId: CLUB,
        firstName: "Nika",
        lastName: "Roberta Crevatini",
        email: "shared@example.com",
        active: true,
      },
      {
        id: 3,
        clubId: OTHER_CLUB,
        firstName: "Other",
        lastName: "Club",
        email: "other@example.com",
        active: true,
      },
    ],
    parents: [
      {
        id: 10,
        clubId: CLUB,
        firstName: "Ana",
        lastName: "Parent",
        email: "ana@example.com",
      },
    ],
    coaches: [
      {
        id: "coach-1",
        clubId: CLUB,
        firstName: "Marko",
        lastName: "Coach",
        email: "marko@example.com",
        active: true,
      },
    ],
    groups: [{ id: "group-1", clubId: CLUB, programId: "program-1", name: "U11" }],
    programs: [{ id: "program-1", clubId: CLUB, name: "Football" }],
    memberships: [{ memberId: 1, groupId: "group-1" }],
    guardians: [{ memberId: 1, parentId: 10 }],
    preferences: [],
    suppressions: [],
    ...overrides,
  };
}

function selection(partial: Partial<RecipientSelection> = {}): RecipientSelection {
  return { ...emptyRecipientSelection(), ...partial };
}

const en = communicationsMessages("en");
const hr = communicationsMessages("hr");
const picker = source("app/dashboard/communications/_components/RecipientPicker.tsx");
const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");
const editor = source("app/dashboard/communications/_components/CommunicationEditor.tsx");
const actions = source("app/dashboard/communications/_lib/compose-actions.ts");

pass("1. unselected member shows Select", () => {
  assert.equal(recipientSelectionActionLabel(false, en), "Select");
  assert.match(picker, /recipientSelectionActionLabel\(selected\(hit\)/);
  assert.doesNotMatch(picker, /selected\(hit\) \? copy\.remove : copy\.selectedCount/);
});

pass("2. selected member shows Remove", () => {
  assert.equal(recipientSelectionActionLabel(true, en), "Remove");
});

pass("3. removing returns the label to Select", () => {
  assert.equal(recipientSelectionActionLabel(true, en), "Remove");
  assert.equal(recipientSelectionActionLabel(false, en), "Select");
});

pass("4. parents, coaches, groups and programs use the same Select/Remove labels", () => {
  assert.match(picker, /kind: "member"/);
  assert.match(picker, /kind: "parent"/);
  assert.match(picker, /kind: "coach"/);
  assert.match(picker, /kind: "group"/);
  assert.match(picker, /kind: "program"/);
  assert.match(picker, /recipientSelectionActionLabel\(selected\(hit\)/);
  assert.equal(hr.select, "Odaberi");
  assert.equal(hr.remove, "Ukloni");
});

pass("5. selection counters remain based on selected IDs", () => {
  assert.match(picker, /selection\.memberIds\.length/);
  assert.match(picker, /selection\.parentIds\.length/);
  assert.match(picker, /selection\.coachIds\.length/);
  assert.match(picker, /selection\.groupIds\.length/);
  assert.match(picker, /selection\.programIds\.length/);
  assert.match(picker, /copy\.selectedCount/);
});

pass("6. switching categories preserves selections", () => {
  assert.match(picker, /onClick=\{\(\) => setKind\(item\.kind\)\}/);
  assert.doesNotMatch(picker, /setKind\(item\.kind\);[\s\S]{0,80}onChange\(emptyRecipientSelection/);
  assert.match(picker, /function selected\(hit: RecipientSearchHit\)/);
});

pass("7. recipient preview uses Recipient name", () => {
  assert.match(compose, /copy\.recipientName/);
  assert.doesNotMatch(
    compose,
    /<th className=\{ui\.th\}>\{copy\.name\}<\/th>\s*<th className=\{ui\.th\}>Email<\/th>/
  );
});

pass("8. Templates table still uses Template name", () => {
  assert.match(workspace, /<th className=\{ui\.th\}>\{copy\.name\}<\/th>/);
  assert.match(editor, /\{copy\.name\}/);
  assert.equal(en.name, "Template name");
});

pass("9. HR/EN translations are correct", () => {
  assert.equal(en.select, "Select");
  assert.equal(en.remove, "Remove");
  assert.equal(en.recipientName, "Recipient name");
  assert.equal(en.previewFor, "Preview for");
  assert.equal(hr.select, "Odaberi");
  assert.equal(hr.remove, "Ukloni");
  assert.equal(hr.recipientName, "Ime primatelja");
  assert.equal(hr.previewFor, "Pregled za");
  assert.equal(hr.name, "Naziv predloška");
});

const resolved = resolveCommunicationRecipients({
  clubId: CLUB,
  category: "operational",
  replyMode: "no_reply",
  selection: selection({ memberIds: [1, 2], includeLinkedGuardians: false }),
  directory: directory(),
});
assert.equal(resolved.ok, true);
if (!resolved.ok) {
  throw new Error("expected recipient preview");
}
const preview = resolved.preview;

const eligible = preview.recipients.find((row) => row.classification === "eligible");
const duplicate = preview.recipients.find((row) => row.classification === "duplicate");

pass("10. inspecting an eligible recipient displays that recipient's name and email", () => {
  assert.ok(eligible);
  assert.equal(
    personalizationPreviewIdentity(eligible, en.classificationMissing),
    `${eligible.displayName} · ${eligible.emailNormalized}`
  );
  assert.match(compose, /copy\.previewFor/);
  assert.match(compose, /personalizationPreviewIdentity\(inspected/);
  assert.match(compose, /setInspected\(recipient\)/);
  assert.doesNotMatch(compose, /setInspected\(result\.preview\.recipient\)/);
});

pass("11. inspecting a duplicate displays the duplicate row identity", () => {
  assert.ok(duplicate);
  assert.notEqual(duplicate.displayName, eligible?.displayName);
  assert.equal(
    personalizationPreviewIdentity(duplicate, en.classificationMissing),
    `${duplicate.displayName} · ${duplicate.emailNormalized}`
  );
  assert.notEqual(
    personalizationPreviewIdentity(duplicate, en.classificationMissing),
    personalizationPreviewIdentity(eligible!, en.classificationMissing)
  );
});

pass("12. duplicate status is clearly visible", () => {
  assert.match(compose, /classificationLabel\(copy, inspected\.classification\)/);
  assert.match(compose, /inspected\.classification === "duplicate"/);
  assert.match(compose, /copy\.duplicateNoSecondSend/);
  assert.equal(en.classificationDuplicate, "Duplicate");
  assert.equal(hr.classificationDuplicate, "Duplikat");
});

pass("13. related members remain correctly associated", () => {
  assert.ok(eligible);
  assert.deepEqual(eligible.relatedMemberNames, [
    "Robert Crevatini",
    "Nika Roberta Crevatini",
  ]);
  assert.match(compose, /inspected\.relatedMemberNames\.join/);
  assert.doesNotMatch(compose, /relatedMemberNames\[0\]/);
});

pass("14. shared-address personalization uses safe fallbacks", () => {
  assert.ok(eligible);
  const values = personalizationValuesForRecipient(eligible, "ABASA");
  assert.equal(eligible.sharedAddress, true);
  assert.equal(values.usedNeutralMemberFallback, true);
  assert.equal(values.member_first_name, "Member");
  assert.match(compose, /copy\.neutralFallback/);
});

pass("15. failed inspection clears stale identity", () => {
  assert.match(compose, /setInspected\(null\);\s*setPersonalization\(null\);/);
  assert.match(
    compose,
    /setInspected\(null\);\s*setPersonalization\(null\);\s*setErrorCode\(!result\.ok && "code" in result \? result\.code : "load_failed"\)/
  );
  assert.match(compose, /catch \{[\s\S]*setInspected\(null\);[\s\S]*setPersonalization\(null\);[\s\S]*setErrorCode\("load_failed"\)/);
});

pass("16. overlapping inspections cannot display stale results", () => {
  assert.equal(shouldApplyInspectionResult(1, 2), false);
  assert.equal(shouldApplyInspectionResult(2, 2), true);
  assert.match(compose, /shouldApplyInspectionResult\(seq, inspectSeq\.current\)/);
  assert.match(compose, /result\.preview\.recipient\.key !== recipient\.key/);
  assert.match(compose, /inspectSeq\.current \+= 1;\s*setInspected\(null\);\s*setPersonalization\(null\);/);
  assert.match(compose, /disabled=\{busy\}/);
  assert.equal(
    recipientPreviewInputsMatch(
      {
        category: "operational",
        replyMode: "no_reply",
        selection: selection({ memberIds: [1], includeLinkedGuardians: false }),
      },
      {
        category: "marketing",
        replyMode: "no_reply",
        selection: selection({ memberIds: [1], includeLinkedGuardians: false }),
      }
    ),
    false
  );
  assert.match(compose, /recipientPreviewInputsMatch\(snapshot/);
  assert.match(compose, /category: snapshot\.category/);
  assert.match(compose, /reviewOwner\.current === seq/);
  assert.match(compose, /if \(reviewOwner\.current !== 0\) \{\s*reviewOwner\.current = 0;\s*if \(!prepareOwner\.current\) setBusy\(false\);/);
  assert.match(compose, /prepareOwner\.current = true/);
  assert.match(compose, /prepareOwner\.current = false/);
});

pass("17. cross-tenant information is never exposed", () => {
  const isolated = resolveCommunicationRecipients({
    clubId: CLUB,
    category: "operational",
    replyMode: "no_reply",
    selection: selection({ memberIds: [3], includeLinkedGuardians: false }),
    directory: directory(),
  });
  assert.equal(isolated.ok, false);
  if (!isolated.ok) {
    assert.equal(isolated.code, "cross_club");
  }
  assert.match(actions, /requireCommunicationsManager/);
  assert.match(actions, /\.eq\("club_id", clubId\)/);
  assert.doesNotMatch(actions, /p_club_id/);
});

pass("18. existing E3 recipient resolver behavior remains unchanged", () => {
  assert.equal(preview.uniqueEligibleCount, 1);
  assert.equal(preview.sharedAddressCount >= 1, true);
  assert.equal(
    preview.recipients.filter((row) => row.classification === "duplicate").length,
    1
  );
  assert.match(actions, /previewCommunicationRecipients/);
  assert.doesNotMatch(actions, /recipient-ux/);
});

pass("19. existing E2 Templates and Drafts remain functional", () => {
  assert.match(workspace, /createTemplate/);
  assert.match(workspace, /createDraft/);
  assert.match(workspace, /copy\.name/);
});

pass("20. no Resend call or email sending occurs", () => {
  assert.doesNotMatch(compose, /resend-adapter/);
  assert.doesNotMatch(compose, /api\.resend\.com/);
  assert.doesNotMatch(actions, /resend-adapter/);
  assert.doesNotMatch(actions, /api\.resend\.com/);
  assert.match(compose, /noSendPhase/);
});
