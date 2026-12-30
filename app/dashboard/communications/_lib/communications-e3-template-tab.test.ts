import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  composeFromTemplateHref,
  emailingTabHref,
  isCommunicationRecordId,
  isTemplatePickMode,
  resolveEmailingTab,
} from "@/app/dashboard/communications/_lib/emailing-navigation";
import {
  communicationsErrorMessage,
  communicationsMessages,
} from "@/app/dashboard/communications/_lib/i18n";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const TEMPLATE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

pass("direct tab query values resolve to the matching Emailing tab", () => {
  assert.equal(resolveEmailingTab("compose"), "compose");
  assert.equal(resolveEmailingTab("templates"), "templates");
  assert.equal(resolveEmailingTab("drafts"), "drafts");
  assert.equal(resolveEmailingTab("sent"), "sent");
  assert.equal(resolveEmailingTab(["drafts"]), "drafts");
});

pass("invalid or missing tab values fall back safely", () => {
  assert.equal(resolveEmailingTab(undefined), "templates");
  assert.equal(resolveEmailingTab(null), "templates");
  assert.equal(resolveEmailingTab(""), "templates");
  assert.equal(resolveEmailingTab("inbox"), "templates");
  assert.equal(resolveEmailingTab(["nope"]), "templates");
});

pass("tab hrefs update the URL without a full reload target", () => {
  assert.equal(emailingTabHref("compose"), "/dashboard/communications/emailing?tab=compose");
  assert.equal(
    emailingTabHref("templates"),
    "/dashboard/communications/emailing?tab=templates"
  );
  assert.equal(emailingTabHref("drafts"), "/dashboard/communications/emailing?tab=drafts");
  assert.equal(emailingTabHref("sent"), "/dashboard/communications/emailing?tab=sent");
  assert.equal(
    emailingTabHref("compose", { pickTemplate: true }),
    "/dashboard/communications/emailing?tab=compose&pick=template"
  );
  assert.equal(
    composeFromTemplateHref(TEMPLATE_ID),
    `/dashboard/communications/emailing/compose?template=${TEMPLATE_ID}`
  );
});

pass("template pick mode is limited to Compose", () => {
  assert.equal(isTemplatePickMode("compose", "template"), true);
  assert.equal(isTemplatePickMode("templates", "template"), false);
  assert.equal(isTemplatePickMode("compose", "other"), false);
  assert.equal(isCommunicationRecordId(TEMPLATE_ID), true);
  assert.equal(isCommunicationRecordId("not-a-uuid"), false);
  assert.equal(isCommunicationRecordId(""), false);
});

pass("Compose Start from template opens in-place template selection", () => {
  const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");
  const page = source("app/dashboard/communications/emailing/page.tsx");

  assert.match(workspace, /useSearchParams/);
  assert.match(workspace, /resolveEmailingTab\(searchParams\.get\("tab"\)/);
  assert.match(workspace, /emailingTabHref\(key\)/);
  assert.match(workspace, /emailingTabHref\("compose", \{ pickTemplate: true \}\)/);
  assert.match(workspace, /copy\.pickTemplateTitle/);
  assert.match(workspace, /copy\.useTemplateCompose/);
  assert.match(workspace, /copy\.searchTemplates/);
  assert.match(workspace, /template\.name/);
  assert.match(workspace, /template\.subject/);
  assert.match(workspace, /copy\[template\.category\]/);
  assert.match(workspace, /copy\.createTemplate/);
  assert.match(workspace, /copy\.emptyTemplates/);
  assert.doesNotMatch(workspace, /useState<TabKey>/);
  assert.doesNotMatch(workspace, /setTab\(/);
  assert.doesNotMatch(workspace, /\?tab=templates/);
  assert.match(page, /resolveEmailingTab\(searchParams\?\.tab\)/);
  assert.match(page, /Suspense/);
});

pass("Use template opens Compose from a server-validated template", () => {
  const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");
  const composePage = source("app/dashboard/communications/emailing/compose/page.tsx");
  const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
  const actions = source("app/dashboard/communications/_lib/actions.ts");

  assert.match(workspace, /prepareComposeFromTemplateAction/);
  assert.match(workspace, /composeFromTemplateHref\(result\.template\.id\)/);
  assert.match(workspace, /seq !== templateUseSeq\.current \|\| !pickingTemplateRef\.current/);
  assert.match(workspace, /disabled=\{busy\}/);
  assert.doesNotMatch(workspace, /createDraftFromTemplateAction\(selectedTemplateId\)/);
  assert.match(composePage, /getCommunicationTemplate/);
  assert.match(composePage, /isCommunicationRecordId/);
  assert.match(composePage, /startingTemplate/);
  assert.match(composePage, /templateError/);
  assert.match(compose, /providedTemplate \?\?/);
  assert.match(compose, /startingTemplate\?\.subject/);
  assert.match(compose, /startingTemplate\?\.htmlBody/);
  assert.match(compose, /startingTemplate\?\.brandingEnabled/);
  assert.match(compose, /templateError/);
  assert.doesNotMatch(compose, /const startingTemplate = templateError\s*\? null/);
  assert.match(actions, /export async function prepareComposeFromTemplateAction/);
  assert.match(actions, /sanitizeCommunicationHtml/);
  const prepare = actions.slice(
    actions.indexOf("export async function prepareComposeFromTemplateAction"),
    actions.indexOf("export async function createDraftFromTemplateAction")
  );
  assert.match(prepare, /getCommunicationTemplate\(templateId\)/);
  assert.doesNotMatch(prepare, /create_communication_draft/);
  assert.doesNotMatch(prepare, /htmlBody: input/);
});

pass("template reads stay club scoped and reject foreign or invalid IDs", () => {
  const actions = source("app/dashboard/communications/_lib/actions.ts");
  const getter = actions.slice(
    actions.indexOf("export async function getCommunicationTemplate"),
    actions.indexOf("export async function getCommunicationDraft")
  );
  const lister = actions.slice(
    actions.indexOf("export async function listCommunicationTemplates"),
    actions.indexOf("export async function listCommunicationDrafts")
  );

  assert.match(getter, /requireCommunicationsManager/);
  assert.match(getter, /isCommunicationRecordId\(templateId\)/);
  assert.match(getter, /\.eq\("id", templateId\)/);
  assert.match(getter, /\.eq\("club_id", access\.clubId\)/);
  assert.match(getter, /code: "not_found"/);
  assert.match(getter, /code: "load_failed"/);
  assert.match(lister, /\.eq\("club_id", access\.clubId\)/);
  assert.doesNotMatch(getter, /p_club_id/);
});

pass("saving a composition stores an independent draft snapshot", () => {
  const compose = source("app/dashboard/communications/_components/ComposeWorkspace.tsx");
  const save = source("app/dashboard/communications/_lib/compose-actions.ts");
  const e2 = source("supabase/ci/communications_e2/01_templates_drafts_tests.sql");

  assert.match(compose, /saveCommunicationComposeAction/);
  assert.match(compose, /templateId: templateId \|\| null/);
  assert.match(save, /p_template_id: input\.templateId \?\? null/);
  assert.match(save, /p_html_body: validated\.value\.htmlBody/);
  assert.match(save, /getCommunicationTemplate\(input\.templateId\)/);
  assert.match(e2, /draft snapshot changed after template edit/);
  assert.doesNotMatch(save, /update_communication_template/);
});

pass("existing Templates and Drafts CRUD and Start blank remain available", () => {
  const workspace = source("app/dashboard/communications/_components/EmailingWorkspace.tsx");

  assert.match(workspace, /copy\.startBlank/);
  assert.match(workspace, /\/dashboard\/communications\/emailing\/compose/);
  assert.match(workspace, /duplicateCommunicationTemplateAction/);
  assert.match(workspace, /deleteCommunicationTemplateAction/);
  assert.match(workspace, /deleteCommunicationDraftAction/);
  assert.match(workspace, /createDraftFromTemplateAction/);
  assert.match(workspace, /copy\.createTemplate/);
  assert.match(workspace, /copy\.createDraft/);
  assert.match(workspace, /copy\.openCompose/);
});

pass("HR and EN labels cover template selection and failures", () => {
  const en = communicationsMessages("en");
  const hr = communicationsMessages("hr");

  assert.equal(en.useTemplateCompose, "Use template");
  assert.equal(hr.useTemplateCompose, "Upotrijebi predložak");
  assert.equal(en.pickTemplateTitle, "Choose a template");
  assert.equal(hr.pickTemplateTitle, "Odaberite predložak");
  assert.notEqual(en.errorSelectTemplate, hr.errorSelectTemplate);
  assert.notEqual(en.errorNavigate, hr.errorNavigate);
  assert.equal(communicationsErrorMessage("not_found", "en"), en.errorNotFound);
  assert.equal(communicationsErrorMessage("not_found", "hr"), hr.errorNotFound);
  assert.equal(communicationsErrorMessage("load_failed", "hr"), hr.errorLoad);
  assert.equal(communicationsErrorMessage("no_club", "en"), en.noClub);
});

pass("hotfix paths never send email or call Resend", () => {
  const files = [
    "app/dashboard/communications/_components/EmailingWorkspace.tsx",
    "app/dashboard/communications/_components/ComposeWorkspace.tsx",
    "app/dashboard/communications/_lib/actions.ts",
    "app/dashboard/communications/_lib/compose-actions.ts",
    "app/dashboard/communications/emailing/page.tsx",
    "app/dashboard/communications/emailing/compose/page.tsx",
  ];

  for (const file of files) {
    const text = source(file);
    assert.doesNotMatch(text, /resend-adapter/);
    assert.doesNotMatch(text, /api\.resend\.com/);
    assert.doesNotMatch(text, /Send email/);
  }
});
