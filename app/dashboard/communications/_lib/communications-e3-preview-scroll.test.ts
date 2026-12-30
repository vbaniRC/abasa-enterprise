import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";
import {
  consumePreviewScroll,
  nextPreviewScrollSeq,
  prefersReducedMotion,
  previewScrollBehavior,
  scrollPreviewSectionIntoView,
  shouldApplyPreviewScroll,
} from "@/app/dashboard/communications/_lib/preview-scroll";
import {
  emptyRecipientSelection,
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

function fakeTarget() {
  const calls: ScrollIntoViewOptions[] = [];
  return {
    calls,
    scrollIntoView(options?: ScrollIntoViewOptions) {
      calls.push(options ?? {});
    },
  };
}

const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
const emailPreview = source("app/dashboard/communications/_components/EmailPreview.tsx");
const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");
const actions = source("app/dashboard/communications/_lib/compose-actions.ts");
const helper = source("app/dashboard/communications/_lib/preview-scroll.ts");
const en = communicationsMessages("en");
const hr = communicationsMessages("hr");

pass("1. Preview click reveals Email preview", () => {
  assert.match(compose, /function revealEmailPreview\(\)/);
  assert.match(compose, /onClick=\{\(\) => revealEmailPreview\(\)\}/);
  assert.match(compose, /\{showEmailPreview \? \(/);
  assert.match(compose, /id="compose-email-preview"/);
  assert.match(compose, /title=\{copy\.previewTitle\}/);
  assert.equal(en.preview, "Preview");
  assert.equal(hr.preview, "Pregled");
});

pass("2. Scroll occurs after the preview is rendered", () => {
  assert.match(compose, /useLayoutEffect\(\(\) => \{/);
  assert.match(compose, /pendingEmailPreviewScrollSeq/);
  assert.match(compose, /emailPreviewRef/);
  assert.match(compose, /consumePreviewScroll\(\{/);
  assert.match(helper, /block: "start"/);
  assert.doesNotMatch(compose, /setTimeout\(/);
  assert.doesNotMatch(helper, /setTimeout\(/);

  const target = fakeTarget();
  const waiting = consumePreviewScroll({
    pendingSeq: 1,
    latestSeq: 1,
    target: null,
    reduceMotion: false,
  });
  assert.equal(waiting.scrolled, false);
  assert.equal(waiting.pendingSeq, 1);
  assert.equal(target.calls.length, 0);

  const ready = consumePreviewScroll({
    pendingSeq: 1,
    latestSeq: 1,
    target,
    reduceMotion: false,
  });
  assert.equal(ready.scrolled, true);
  assert.equal(ready.pendingSeq, null);
  assert.deepEqual(target.calls, [{ behavior: "smooth", block: "start" }]);
});

pass("3. Email preview heading remains visible", () => {
  assert.match(compose, /className="scroll-mt-4"/);
  assert.match(compose, /title=\{copy\.previewTitle\}/);
  assert.match(helper, /block: "start"/);
  assert.equal(en.previewTitle, "Email preview");
  assert.equal(hr.previewTitle, "Pregled e-pošte");
});

pass("4. Review recipients scrolls after successful resolution", () => {
  assert.match(
    compose,
    /onClick=\{\(\) => void reviewRecipients\(\{ scrollOnSuccess: true \}\)\}/
  );
  assert.match(
    compose,
    /shouldApplyPreviewScroll\(scrollSeq, previewScrollSeq\.current\)/
  );
  assert.match(compose, /pendingRecipientScrollSeq\.current = scrollSeq;/);
  assert.match(compose, /id="compose-recipient-preview"/);
  assert.match(compose, /title=\{copy\.recipientPreview\}/);
  assert.match(compose, /copy\.totalSelected/);
  assert.equal(en.resolveRecipients, "Review recipients");
  assert.equal(hr.resolveRecipients, "Pregledaj primatelje");
});

pass("5. Failed recipient resolution does not scroll to stale content", () => {
  assert.match(
    compose,
    /if \(!result\.ok \|\| !\("preview" in result\)\) \{\s*pendingRecipientScrollSeq\.current = null;/
  );
  assert.match(
    compose,
    /catch \{\s*if \(seq !== reviewSeq\.current\) return;\s*pendingRecipientScrollSeq\.current = null;\s*setErrorCode\("load_failed"\);/
  );
  const target = fakeTarget();
  const failed = consumePreviewScroll({
    pendingSeq: null,
    latestSeq: 2,
    target,
    reduceMotion: false,
  });
  assert.equal(failed.scrolled, false);
  assert.equal(target.calls.length, 0);
});

pass("6. Repeated rerenders do not trigger additional scrolling", () => {
  const target = fakeTarget();
  const first = consumePreviewScroll({
    pendingSeq: 4,
    latestSeq: 4,
    target,
    reduceMotion: true,
  });
  const second = consumePreviewScroll({
    pendingSeq: first.pendingSeq,
    latestSeq: 4,
    target,
    reduceMotion: true,
  });
  assert.equal(first.scrolled, true);
  assert.equal(second.scrolled, false);
  assert.equal(target.calls.length, 1);
  assert.match(compose, /pendingEmailPreviewScrollSeq\.current = result\.pendingSeq/);
  assert.match(compose, /pendingRecipientScrollSeq\.current = result\.pendingSeq/);
});

pass("7. Only the latest valid preview request triggers scrolling", () => {
  assert.equal(shouldApplyPreviewScroll(1, 2), false);
  assert.equal(shouldApplyPreviewScroll(2, 2), true);
  const stale = fakeTarget();
  const latest = fakeTarget();
  const ignored = consumePreviewScroll({
    pendingSeq: 1,
    latestSeq: 2,
    target: stale,
    reduceMotion: false,
  });
  const applied = consumePreviewScroll({
    pendingSeq: 2,
    latestSeq: 2,
    target: latest,
    reduceMotion: false,
  });
  assert.equal(ignored.scrolled, false);
  assert.equal(stale.calls.length, 0);
  assert.equal(applied.scrolled, true);
  assert.equal(latest.calls.length, 1);
  assert.match(compose, /if \(seq !== reviewSeq\.current\) return;/);
  assert.match(compose, /pendingRecipientScrollSeq\.current = null;/);
  assert.equal(nextPreviewScrollSeq(1), 2);
  assert.match(compose, /previewScrollSeq/);
  assert.match(compose, /pendingEmailPreviewScrollSeq\.current = null;/);
  assert.match(
    compose,
    /shouldApplyPreviewScroll\(scrollSeq, previewScrollSeq\.current\)/
  );
  assert.match(compose, /pendingRecipientScrollSeq\.current = null;/);
  const laterPreview = consumePreviewScroll({
    pendingSeq: 1,
    latestSeq: 2,
    target: fakeTarget(),
    reduceMotion: false,
  });
  assert.equal(laterPreview.scrolled, false);
});

pass("8. Reduced-motion preference is respected", () => {
  assert.equal(prefersReducedMotion({ matches: true }), true);
  assert.equal(prefersReducedMotion({ matches: false }), false);
  assert.equal(previewScrollBehavior(true), "auto");
  assert.equal(previewScrollBehavior(false), "smooth");
  const reduced = fakeTarget();
  const animated = fakeTarget();
  scrollPreviewSectionIntoView(reduced, { reduceMotion: true });
  scrollPreviewSectionIntoView(animated, { reduceMotion: false });
  assert.deepEqual(reduced.calls, [{ behavior: "auto", block: "start" }]);
  assert.deepEqual(animated.calls, [{ behavior: "smooth", block: "start" }]);
  assert.match(helper, /prefers-reduced-motion: reduce/);
});

pass("9. Keyboard activation works", () => {
  assert.match(compose, /type="button"[\s\S]*revealEmailPreview\(\)/);
  assert.match(
    compose,
    /type="button"[\s\S]*reviewRecipients\(\{ scrollOnSuccess: true \}\)/
  );
  assert.match(compose, /role="status" aria-live="polite"/);
  assert.match(compose, /copy\.emailPreviewReady/);
  assert.match(compose, /copy\.recipientPreviewReady/);
  assert.equal(en.emailPreviewReady, "Email preview is ready.");
  assert.equal(hr.recipientPreviewReady, "Pregled primatelja je spreman.");
  assert.doesNotMatch(compose, /\.focus\(/);
});

pass("10. Desktop/Mobile preview switching does not trigger scrolling", () => {
  assert.match(emailPreview, /setWidth\("desktop"\)/);
  assert.match(emailPreview, /setWidth\("mobile"\)/);
  assert.doesNotMatch(emailPreview, /scrollIntoView/);
  assert.doesNotMatch(emailPreview, /consumePreviewScroll/);
  assert.match(compose, /copy\.previewDesktop|EmailPreview/);
});

pass("11. Saving a draft does not trigger scrolling", () => {
  const saveDraft = compose.slice(
    compose.indexOf("async function saveDraft()"),
    compose.indexOf("async function reviewRecipients")
  );
  assert.match(compose, /onClick=\{\(\) => void saveDraft\(\)\}/);
  assert.doesNotMatch(saveDraft, /pendingEmailPreviewScrollSeq/);
  assert.doesNotMatch(saveDraft, /pendingRecipientScrollSeq/);
  assert.doesNotMatch(saveDraft, /consumePreviewScroll/);
  assert.doesNotMatch(saveDraft, /scrollIntoView/);
  assert.match(compose, /await reviewRecipients\(\);/);
  assert.doesNotMatch(compose, /await reviewRecipients\(\{ scrollOnSuccess: true \}\);/);
});

pass("12. Existing E3 recipient resolution remains unchanged", () => {
  const clubId = "11111111-1111-4111-8111-111111111111";
  const directory: RecipientDirectory = {
    clubId,
    members: [
      {
        id: 1,
        clubId,
        firstName: "Robert",
        lastName: "Crevatini",
        email: "shared@example.com",
        active: true,
      },
      {
        id: 2,
        clubId,
        firstName: "Nika",
        lastName: "Roberta Crevatini",
        email: "shared@example.com",
        active: true,
      },
    ],
    parents: [],
    coaches: [],
    groups: [],
    programs: [],
    memberships: [],
    guardians: [],
    preferences: [],
    suppressions: [],
  };
  const resolved = resolveCommunicationRecipients({
    clubId,
    category: "operational",
    replyMode: "no_reply",
    selection: {
      ...emptyRecipientSelection(),
      memberIds: [1, 2],
      includeLinkedGuardians: false,
    },
    directory,
  });
  assert.equal(resolved.ok, true);
  if (!resolved.ok) throw new Error("expected recipient preview");
  assert.equal(resolved.preview.uniqueEligibleCount, 1);
  assert.equal(
    resolved.preview.recipients.filter((row) => row.classification === "duplicate").length,
    1
  );
  assert.match(actions, /previewCommunicationRecipients/);
  assert.doesNotMatch(actions, /preview-scroll/);
});

pass("13. Existing E2 Templates and Drafts remain functional", () => {
  assert.match(workspace, /createTemplate/);
  assert.match(workspace, /createDraft/);
  assert.match(workspace, /copy\.name/);
});

pass("14. No Resend API call or email sending occurs", () => {
  assert.doesNotMatch(compose, /resend-adapter/);
  assert.doesNotMatch(compose, /api\.resend\.com/);
  assert.doesNotMatch(actions, /resend-adapter/);
  assert.doesNotMatch(actions, /api\.resend\.com/);
  assert.doesNotMatch(helper, /resend/);
  assert.match(compose, /noSendPhase/);
});
