import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  communicationsMessages,
  resolveCommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";
import {
  findUnknownPlaceholders,
  renderPreviewPlaceholders,
} from "@/app/dashboard/communications/_lib/placeholders";
import {
  communicationHtmlToText,
  isSafeCommunicationHref,
  sanitizeCommunicationHtml,
} from "@/app/dashboard/communications/_lib/sanitize";
import {
  duplicateTemplateName,
  editorFingerprint,
  validateCommunicationContent,
} from "@/app/dashboard/communications/_lib/validation";
import {
  isClubManagerProfile,
  navKeysForAccess,
} from "@/app/dashboard/_lib/authz-shared";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("sanitizer keeps safe formatting and drops scripts", () => {
  const clean = sanitizeCommunicationHtml(
    '<p>Hello <strong>club</strong></p><script>alert(1)</script><p onclick="alert(1)">Safe</p>'
  );
  assert.match(clean, /<strong>club<\/strong>/);
  assert.doesNotMatch(clean, /script/i);
  assert.doesNotMatch(clean, /onclick/i);
  assert.match(clean, /Safe/);
});

pass("dangerous links are rejected", () => {
  assert.equal(isSafeCommunicationHref("javascript:alert(1)"), false);
  assert.equal(isSafeCommunicationHref("data:text/html,hi"), false);
  assert.equal(isSafeCommunicationHref("https://abasa.example/path"), true);
  const clean = sanitizeCommunicationHtml(
    '<a href="javascript:alert(1)">Bad</a><a href="https://abasa.example">Good</a>'
  );
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /https:\/\/abasa.example/);
});

pass("preview rendering uses only sanitized html", () => {
  const preview = sanitizeCommunicationHtml(
    '<iframe src="https://evil.example"></iframe><p>Visible</p>'
  );
  assert.doesNotMatch(preview, /iframe/i);
  assert.match(preview, /Visible/);
});

pass("plain text conversion preserves a delivery path", () => {
  assert.equal(
    communicationHtmlToText("<p>Hello</p><ul><li>One</li></ul>"),
    "Hello\n- One"
  );
});

pass("unknown placeholders are rejected and known ones render as samples", () => {
  assert.deepEqual(findUnknownPlaceholders("Hello {{member_first_name}}"), []);
  assert.deepEqual(findUnknownPlaceholders("Hello {{secret_token}}"), ["secret_token"]);
  assert.equal(
    renderPreviewPlaceholders("{{club_name}} / {{member_first_name}}", "Aura"),
    "Aura / Ana"
  );
  assert.equal(
    renderPreviewPlaceholders("{{__defineGetter__}}", "Aura"),
    "{{__defineGetter__}}"
  );
});

pass("template validation covers name, subject, category, and placeholders", () => {
  assert.equal(
    validateCommunicationContent({
      name: " ",
      category: "operational",
      subject: "Hello",
      htmlBody: "<p>Hi</p>",
      brandingEnabled: true,
    }).ok,
    false
  );
  assert.equal(
    validateCommunicationContent({
      name: "Welcome",
      category: "billing",
      subject: "Hello",
      htmlBody: "<p>Hi</p>",
      brandingEnabled: true,
    }).ok,
    false
  );
  assert.equal(
    validateCommunicationContent({
      name: "Welcome",
      category: "financial",
      subject: "Hello {{club_name}}",
      htmlBody: "<p>Hi</p>",
      brandingEnabled: true,
    }).ok,
    true
  );
  const unknown = validateCommunicationContent({
    name: "Welcome",
    category: "marketing",
    subject: "Hello",
    htmlBody: "<p>{{password}}</p>",
    brandingEnabled: true,
  });
  assert.equal(unknown.ok, false);
});

pass("duplicate names stay distinguishable and snapshots compare cleanly", () => {
  assert.equal(duplicateTemplateName("Welcome"), "Welcome (copy)");
  assert.notEqual(
    editorFingerprint({
      name: "A",
      category: "operational",
      subject: "One",
      htmlBody: "<p>A</p>",
      brandingEnabled: true,
    }),
    editorFingerprint({
      name: "A",
      category: "operational",
      subject: "Two",
      htmlBody: "<p>A</p>",
      brandingEnabled: true,
    })
  );
});

pass("HR and EN catalogs cover the Emailing interface", () => {
  const en = communicationsMessages("en");
  const hr = communicationsMessages("hr");
  assert.equal(resolveCommunicationsLocale("hr-HR"), "hr");
  for (const key of Object.keys(en) as Array<keyof typeof en>) {
    assert.ok(en[key]);
    assert.ok(hr[key]);
  }
  assert.notEqual(en.tabTemplates, hr.tabTemplates);
});

pass("manager navigation includes Communications and coaches do not", () => {
  assert.ok(
    navKeysForAccess({ canManageClub: true, role: "admin" }).includes("communications")
  );
  assert.ok(
    navKeysForAccess({
      canManageClub: true,
      role: "owner",
      coachAccess: true,
    }).includes("communications")
  );
  assert.equal(
    navKeysForAccess({ canManageClub: false, role: "coach" }).includes("communications"),
    false
  );
});

pass("E2 UI stays manager gated, localized, and non-sending", () => {
  const layout = source("app/dashboard/communications/layout.tsx");
  const actions = source("app/dashboard/communications/_lib/actions.ts");
  const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");
  const editor = source("app/dashboard/communications/_components/CommunicationEditor.tsx");
  const preview = source("app/dashboard/communications/_components/EmailPreview.tsx");
  const migration = source(
    "supabase/migrations/20261230100000_communications_e2_templates_drafts_v1.sql"
  );

  assert.match(layout, /ManagerOnlyGate/);
  assert.match(actions, /requireCommunicationsManager/);
  assert.match(actions, /getMembersAuthClient/);
  assert.match(actions, /sanitizeCommunicationHtml/);
  assert.match(actions, /getMembersAdminClient/);
  assert.doesNotMatch(actions, /p_club_id/);
  assert.doesNotMatch(actions, /resend-adapter/);
  assert.doesNotMatch(actions, /api\.resend\.com/);
  assert.match(workspace, /copy.tabCompose/);
  assert.match(workspace, /copy.tabSent/);
  assert.match(workspace, /copy.composeBody/);
  const sentHistory = source("app/dashboard/communications/_components/SentHistory.tsx");
  assert.match(sentHistory, /copy.sentBody/);
  assert.match(workspace, /SentHistory/);
  assert.doesNotMatch(workspace, /Send email/);
  assert.match(editor, /unsavedTitle/);
  assert.match(editor, /beforeunload/);
  assert.match(editor, /onDocumentClick/);
  assert.match(actions, /missingBrandingColumn\(query\.error\.message\)/);
  assert.match(actions, /branding_kept/);
  assert.match(editor, /warning=branding/);
  assert.match(editor, /communicationsErrorMessage\(errorCode, locale\)/);
  assert.doesNotMatch(editor, /setError\(communicationsMessages\(locale\)\.warningBrandingKept\)/);
  assert.match(editor, /setPendingHref\(destination\)/);
  assert.match(actions, /delete_communication_template/);
  assert.match(actions, /brandingEnabled/);
  assert.match(preview, /sanitizeCommunicationHtml/);
  assert.match(preview, /previewSample/);
  assert.match(migration, /update_communication_template/);
  assert.match(migration, /delete_communication_draft/);
  assert.match(migration, /private.can_manage_club|require_communication_manager/);
  assert.doesNotMatch(migration, /communication_recipients/);
  assert.doesNotMatch(migration, /record_communication_delivery_event/);
});

pass("OWNER, ADMINISTRATOR, and OWNER + COACH stay authorized; coach and member do not", () => {
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
  assert.equal(
    navKeysForAccess({
      canManageClub: true,
      role: "coach",
      coachAccess: true,
    }).includes("communications"),
    true
  );
  assert.equal(
    navKeysForAccess({ canManageClub: false, role: "coach" }).includes("communications"),
    false
  );
  assert.equal(
    navKeysForAccess({ canManageClub: false, role: "member" }).includes("communications"),
    false
  );
});

pass("branding loader uses the session club through the service-role client", () => {
  const actions = source("app/dashboard/communications/_lib/actions.ts");
  const loader = actions.slice(
    actions.indexOf("export async function loadCommunicationBranding"),
    actions.indexOf("export async function listCommunicationTemplates")
  );

  assert.match(loader, /requireCommunicationsManager\(\)/);
  assert.ok(
    loader.indexOf("requireCommunicationsManager()") <
      loader.indexOf("getMembersAdminClient()")
  );
  assert.match(loader, /if \(!access\.clubId\)/);
  assert.match(loader, /code: "no_club"/);
  assert.match(loader, /getMembersAdminClient\(\)/);
  assert.match(loader, /\.from\("club"\)/);
  assert.match(loader, /\.eq\("id", access\.clubId\)/);
  assert.match(loader, /code: "load_failed"/);
  assert.match(loader, /authClient\(\)\.rpc\("get_communication_sender_settings"\)|client\.rpc\("get_communication_sender_settings"\)/);
  assert.doesNotMatch(loader, /authClient\(\)[\s\S]*\.from\("club"\)/);
  assert.doesNotMatch(loader, /p_club_id|clubId:/);
  assert.doesNotMatch(actions, /loadCommunicationBranding\([^)]+/);
});

pass("create pages show one branding error and edit routes keep the shared loader", () => {
  const templateNew = source("app/dashboard/communications/emailing/templates/new/page.tsx");
  const draftNew = source("app/dashboard/communications/emailing/drafts/new/page.tsx");
  const templateEdit = source("app/dashboard/communications/emailing/templates/[id]/page.tsx");
  const draftEdit = source("app/dashboard/communications/emailing/drafts/[id]/page.tsx");
  const templatePreview = source(
    "app/dashboard/communications/emailing/templates/[id]/preview/page.tsx"
  );
  const draftPreview = source(
    "app/dashboard/communications/emailing/drafts/[id]/preview/page.tsx"
  );
  const listPage = source("app/dashboard/communications/emailing/page.tsx");

  for (const page of [templateNew, draftNew]) {
    assert.match(page, /loadCommunicationBranding\(\)/);
    assert.match(page, /branding\.code === "no_club"/);
    const noClubBranch = page.slice(
      page.indexOf("branding.code === \"no_club\""),
      page.indexOf("copy.errorLoad")
    );
    assert.match(noClubBranch, /copy\.noClub/);
    assert.doesNotMatch(noClubBranch, /copy\.errorLoad/);
    assert.match(page, /copy\.errorLoad/);
    assert.doesNotMatch(
      page.slice(page.indexOf("copy.errorLoad") - 180, page.indexOf("copy.errorLoad") + 40),
      /copy\.noClub/
    );
  }

  for (const page of [templateEdit, draftEdit, templatePreview, draftPreview]) {
    assert.match(page, /loadCommunicationBranding\(\)/);
    assert.match(page, /requireCommunicationsManager\(\)/);
  }

  assert.match(listPage, /listCommunicationTemplates\(\)/);
  assert.match(listPage, /listCommunicationDrafts\(\)/);
  assert.doesNotMatch(listPage, /loadCommunicationBranding/);
});

pass("rich-text editor contrast stays theme-aware and out of saved HTML", () => {
  const editor = source("app/dashboard/communications/_components/RichTextEditor.tsx");
  const styles = source("app/dashboard/communications/_components/RichTextEditor.module.css");
  const preview = source("app/dashboard/communications/_components/EmailPreview.tsx");
  const communicationEditor = source(
    "app/dashboard/communications/_components/CommunicationEditor.tsx"
  );

  assert.match(editor, /RichTextEditor\.module\.css/);
  assert.match(editor, /styles\.editor/);
  assert.match(editor, /contentEditable/);
  assert.doesNotMatch(editor, /foreColor|style\.color|color:\s*#|rgb\(255/);
  assert.match(styles, /--color-text-heading/);
  assert.match(styles, /caret-color:\s*rgb\(var\(--color-text-heading\)\)/);
  assert.match(styles, /-webkit-text-fill-color/);
  assert.match(styles, /::selection/);
  assert.match(styles, /--color-accent-strong/);
  assert.match(styles, /list-style:\s*disc/);
  assert.match(styles, /list-style:\s*decimal/);
  assert.match(styles, /\.editor \* \{[\s\S]*background:\s*transparent !important/);
  assert.match(styles, /background-color:\s*transparent !important/);
  assert.doesNotMatch(styles, /#fff|#ffffff|white|color:\s*#000/i);
  assert.match(preview, /sanitizeCommunicationHtml/);
  assert.match(preview, /bg-white p-6 text-slate-900/);
  assert.doesNotMatch(preview, /RichTextEditor\.module\.css|styles\.editor/);
  assert.doesNotMatch(communicationEditor, /RichTextEditor\.module\.css/);

  const cleaned = sanitizeCommunicationHtml(
    '<p style="color: rgb(0, 0, 0); background:#ffffff">Hello {{member_first_name}}</p><h2 style="color:#000000">Title</h2><p bgcolor="#ffffff">Pasted</p><a href="https://abasa.example" style="color:#111111">Link</a>'
  );
  assert.equal(
    cleaned,
    '<p>Hello {{member_first_name}}</p><h2>Title</h2><p>Pasted</p><a href="https://abasa.example" rel="noopener noreferrer">Link</a>'
  );
  assert.doesNotMatch(cleaned, /color:/i);
  assert.doesNotMatch(cleaned, /background/i);
  assert.doesNotMatch(cleaned, /bgcolor/i);
  assert.doesNotMatch(cleaned, /#000|#111|rgb\(0/i);
});
