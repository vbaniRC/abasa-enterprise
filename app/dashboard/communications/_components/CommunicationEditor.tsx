"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { ConfirmDialog } from "@/app/dashboard/communications/_components/ConfirmDialog";
import { EmailPreview } from "@/app/dashboard/communications/_components/EmailPreview";
import { LocaleSwitch } from "@/app/dashboard/communications/_components/LocaleSwitch";
import { RichTextEditor } from "@/app/dashboard/communications/_components/RichTextEditor";
import {
  createCommunicationDraftAction,
  createCommunicationTemplateAction,
  updateCommunicationDraftAction,
  updateCommunicationTemplateAction,
  type CommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import {
  communicationsErrorMessage,
  communicationsMessages,
  resolveCommunicationsLocale,
  type CommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";
import { editorFingerprint } from "@/app/dashboard/communications/_lib/validation";

const LOCALE_KEY = "abasa-communications-locale";

export function CommunicationEditor({
  kind,
  recordId,
  branding,
  initial,
  initialWarning,
}: {
  kind: "template" | "draft";
  recordId?: string;
  branding: CommunicationBranding;
  initialWarning?: "branding" | null;
  initial: {
    name: string;
    category: string;
    subject: string;
    htmlBody: string;
    brandingEnabled: boolean;
  };
}) {
  const router = useRouter();
  const [locale, setLocale] = useState<CommunicationsLocale>("en");
  const [name, setName] = useState(initial.name);
  const [category, setCategory] = useState(initial.category);
  const [subject, setSubject] = useState(initial.subject);
  const [htmlBody, setHtmlBody] = useState(initial.htmlBody);
  const [brandingEnabled, setBrandingEnabled] = useState(initial.brandingEnabled);
  const [savedFingerprint, setSavedFingerprint] = useState(
    editorFingerprint(initial)
  );
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(
    initialWarning === "branding" ? "branding_kept" : null
  );
  const [savedNotice, setSavedNotice] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState("/dashboard/communications/emailing");
  const [warningActive, setWarningActive] = useState(initialWarning === "branding");

  const copy = communicationsMessages(locale);
  const error = errorCode ? communicationsErrorMessage(errorCode, locale) : null;
  const notice = savedNotice ? copy.saved : null;
  const dirty = useMemo(
    () =>
      editorFingerprint({
        name,
        category,
        subject,
        htmlBody,
        brandingEnabled,
      }) !== savedFingerprint,
    [name, category, subject, htmlBody, brandingEnabled, savedFingerprint]
  );

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_KEY);
    if (stored) setLocale(resolveCommunicationsLocale(stored));
  }, []);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    function onDocumentClick(event: MouseEvent) {
      if (!dirty || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== "_self") return;
      const next = new URL(link.href, window.location.href);
      if (next.origin !== window.location.origin) return;
      if (next.pathname === window.location.pathname && next.search === window.location.search) {
        return;
      }
      event.preventDefault();
      setPendingHref(`${next.pathname}${next.search}${next.hash}`);
      setLeaveOpen(true);
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocumentClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onDocumentClick, true);
    };
  }, [dirty]);

  async function save() {
    setBusy(true);
    setErrorCode(null);
    setSavedNotice(false);
    try {
      const result =
        kind === "template"
          ? recordId
            ? await updateCommunicationTemplateAction({
                templateId: recordId,
                name,
                category,
                subject,
                htmlBody,
                brandingEnabled,
              })
            : await createCommunicationTemplateAction({
                name,
                category,
                subject,
                htmlBody,
                brandingEnabled,
              })
          : recordId
            ? await updateCommunicationDraftAction({
                draftId: recordId,
                category,
                subject,
                htmlBody,
                brandingEnabled,
              })
            : await createCommunicationDraftAction({
                category,
                subject,
                htmlBody,
                brandingEnabled,
              });

      if (!result.ok) {
        setErrorCode("code" in result && result.code ? result.code : "save_failed");
        const existingId =
          "templateId" in result && result.templateId
            ? result.templateId
            : "draftId" in result && result.draftId
              ? result.draftId
              : null;
        if (existingId && "code" in result && result.code === "branding_kept") {
          router.push(
            kind === "template"
              ? `/dashboard/communications/emailing/templates/${existingId}?warning=branding`
              : `/dashboard/communications/emailing/drafts/${existingId}?warning=branding`
          );
        }
        return;
      }

      setSavedFingerprint(
        editorFingerprint({ name, category, subject, htmlBody, brandingEnabled })
      );
      setWarningActive(false);
      setErrorCode(null);
      setSavedNotice(true);
      if (recordId && warningActive) {
        router.replace(
          kind === "template"
            ? `/dashboard/communications/emailing/templates/${recordId}`
            : `/dashboard/communications/emailing/drafts/${recordId}`
        );
      }
      if (!recordId) {
        const nextId =
          "templateId" in result
            ? result.templateId
            : "draftId" in result
              ? result.draftId
              : null;
        if (nextId) {
          router.push(
            kind === "template"
              ? `/dashboard/communications/emailing/templates/${nextId}`
              : `/dashboard/communications/emailing/drafts/${nextId}`
          );
        }
      } else {
        router.refresh();
      }
    } catch {
      setErrorCode("save_failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={kind === "template" ? copy.templatesTitle : copy.draftsTitle}
      description={copy.previewNoSend}
      backHref="/dashboard/communications/emailing"
      backLabel={copy.back}
      action={
        <LocaleSwitch
          locale={locale}
          copy={copy}
          onChange={(next) => {
            setLocale(next);
            window.localStorage.setItem(LOCALE_KEY, next);
          }}
        />
      }
    >
      {error ? <ModuleAlert tone="danger">{error}</ModuleAlert> : null}
      {notice ? <ModuleAlert tone="success">{notice}</ModuleAlert> : null}
      <ModuleCard>
        <div className="grid gap-4">
          {kind === "template" ? (
            <label className={ui.label}>
              {copy.name}
              <input
                className={ui.input}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          ) : null}
          <label className={ui.label}>
            {copy.subject}
            <input
              className={ui.input}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          <label className={ui.label}>
            {copy.category}
            <select
              className={ui.input}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="operational">{copy.operational}</option>
              <option value="financial">{copy.financial}</option>
              <option value="marketing">{copy.marketing}</option>
            </select>
          </label>
          <label className="flex items-start gap-3 text-sm text-content">
            <input
              type="checkbox"
              className="mt-1"
              checked={brandingEnabled}
              onChange={(event) => setBrandingEnabled(event.target.checked)}
            />
            <span>
              <span className="font-medium text-heading">{copy.branding}</span>
              <span className="mt-1 block text-content-muted">{copy.brandingHelp}</span>
            </span>
          </label>
          <div>
            <p id="communication-body-label" className={ui.label}>
              {copy.body}
            </p>
            <RichTextEditor
              value={htmlBody}
              onChange={setHtmlBody}
              copy={copy}
              labelledBy="communication-body-label"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={ui.btnPrimary} disabled={busy} onClick={() => void save()}>
              {copy.save}
            </button>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => setShowPreview((current) => !current)}
            >
              {copy.preview}
            </button>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => {
                const destination = "/dashboard/communications/emailing";
                if (!dirty) {
                  router.push(destination);
                  return;
                }
                setPendingHref(destination);
                setLeaveOpen(true);
              }}
            >
              {copy.cancel}
            </button>
          </div>
        </div>
      </ModuleCard>
      {showPreview ? (
        <ModuleCard title={copy.previewTitle}>
          <EmailPreview
            subject={subject}
            htmlBody={htmlBody}
            brandingEnabled={brandingEnabled}
            branding={branding}
            copy={copy}
          />
        </ModuleCard>
      ) : null}
      {leaveOpen ? (
        <ConfirmDialog
          title={copy.unsavedTitle}
          body={copy.unsavedBody}
          confirmLabel={copy.leave}
          cancelLabel={copy.stay}
          onCancel={() => {
            setLeaveOpen(false);
            setPendingHref("/dashboard/communications/emailing");
          }}
          onConfirm={() => router.push(pendingHref)}
        />
      ) : null}
    </ModuleShell>
  );
}
