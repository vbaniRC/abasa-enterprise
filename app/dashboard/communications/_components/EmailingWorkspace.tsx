"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  ModuleAlert,
  ModuleCard,
  ModuleEmpty,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { ConfirmDialog } from "@/app/dashboard/communications/_components/ConfirmDialog";
import { E4DOwnerSendButton } from "@/app/dashboard/communications/_components/E4DOwnerSendButton";
import { SentHistory } from "@/app/dashboard/communications/_components/SentHistory";
import type { SentCampaignSummary } from "@/app/dashboard/communications/_lib/delivery-actions";
import { LocaleSwitch } from "@/app/dashboard/communications/_components/LocaleSwitch";
import {
  createDraftFromTemplateAction,
  deleteCommunicationDraftAction,
  deleteCommunicationTemplateAction,
  duplicateCommunicationTemplateAction,
  prepareComposeFromTemplateAction,
  type CommunicationDraftRecord,
  type CommunicationTemplateRecord,
} from "@/app/dashboard/communications/_lib/actions";
import {
  composeFromTemplateHref,
  emailingTabHref,
  isTemplatePickMode,
  resolveEmailingTab,
  type EmailingTab,
} from "@/app/dashboard/communications/_lib/emailing-navigation";
import {
  communicationsErrorMessage,
  communicationsMessages,
  resolveCommunicationsLocale,
  type CommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";

const LOCALE_KEY = "abasa-communications-locale";

export function EmailingWorkspace({
  initialTab,
  templates,
  drafts,
  loadError,
  sentCampaigns = [],
  sentError = null,
  showE4DOwnerSend = false,
  sendingEnabled = false,
}: {
  initialTab: EmailingTab;
  templates: CommunicationTemplateRecord[];
  drafts: CommunicationDraftRecord[];
  loadError: string | null;
  sentCampaigns?: SentCampaignSummary[];
  sentError?: string | null;
  showE4DOwnerSend?: boolean;
  sendingEnabled?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab = resolveEmailingTab(searchParams.get("tab") ?? initialTab);
  const pickingTemplate = isTemplatePickMode(tab, searchParams.get("pick"));
  const [locale, setLocale] = useState<CommunicationsLocale>("en");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(loadError);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const templateUseSeq = useRef(0);
  const pickingTemplateRef = useRef(pickingTemplate);
  pickingTemplateRef.current = pickingTemplate;
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: "template"; id: string }
    | { kind: "draft"; id: string }
    | null
  >(null);

  const copy = communicationsMessages(locale);

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_KEY);
    if (stored) {
      setLocale(resolveCommunicationsLocale(stored));
    }
  }, []);

  useEffect(() => {
    setError(loadError);
  }, [loadError]);

  useEffect(() => {
    if (!pickingTemplate) {
      templateUseSeq.current += 1;
      setSelectedTemplateId(null);
      setBusy(false);
    }
  }, [pickingTemplate]);

  function changeLocale(next: CommunicationsLocale) {
    setLocale(next);
    window.localStorage.setItem(LOCALE_KEY, next);
  }

  function navigateTo(href: string) {
    try {
      router.push(href);
    } catch {
      setError(copy.errorNavigate);
    }
  }

  const filteredTemplates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return templates.filter((template) => {
      const categoryOk = category === "all" || template.category === category;
      const text = `${template.name} ${template.subject}`.toLowerCase();
      return categoryOk && (!needle || text.includes(needle));
    });
  }, [templates, query, category]);

  const filteredDrafts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return drafts.filter((draft) => {
      const categoryOk = category === "all" || draft.category === category;
      const text = `${draft.subject}`.toLowerCase();
      return categoryOk && (!needle || text.includes(needle));
    });
  }, [drafts, query, category]);

  async function runAction(action: () => Promise<{ ok: boolean; code?: string }>, success: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (!result.ok) {
        setError(communicationsErrorMessage(result.code, locale));
        return;
      }
      setNotice(success);
      router.refresh();
    } catch {
      setError(copy.errorSave);
    } finally {
      setBusy(false);
    }
  }

  async function useSelectedTemplate() {
    if (!selectedTemplateId) {
      setError(copy.errorSelectTemplate);
      return;
    }
    const seq = ++templateUseSeq.current;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await prepareComposeFromTemplateAction(selectedTemplateId);
      if (seq !== templateUseSeq.current || !pickingTemplateRef.current) {
        return;
      }
      if (!result.ok) {
        setError(
          communicationsErrorMessage("code" in result ? result.code : undefined, locale)
        );
        return;
      }
      navigateTo(composeFromTemplateHref(result.template.id));
    } catch {
      if (seq !== templateUseSeq.current || !pickingTemplateRef.current) {
        return;
      }
      setError(copy.errorNavigate);
    } finally {
      if (seq === templateUseSeq.current) {
        setBusy(false);
      }
    }
  }

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={copy.title}
      description={copy.description}
      action={<LocaleSwitch locale={locale} copy={copy} onChange={changeLocale} />}
    >
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={copy.emailing}>
        {(
          [
            ["compose", copy.tabCompose],
            ["sent", copy.tabSent],
            ["drafts", copy.tabDrafts],
            ["templates", copy.tabTemplates],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? ui.btnPrimary : ui.btnSecondary}
            disabled={busy}
            onClick={() => navigateTo(emailingTabHref(key))}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <ModuleAlert tone="danger">
          {error === "load_failed" || error === "no_club"
            ? communicationsErrorMessage(error, locale)
            : error}
        </ModuleAlert>
      ) : null}
      {notice ? <ModuleAlert tone="success">{notice}</ModuleAlert> : null}

      {showE4DOwnerSend ? <E4DOwnerSendButton copy={copy} /> : null}

      {tab === "compose" && !pickingTemplate ? (
        <ModuleCard
          title={copy.composeTitle}
          description={sendingEnabled ? copy.sendReadyPhase : copy.noSendPhase}
        >
          <p className="text-sm leading-6 text-content-muted">{copy.composeBody}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/dashboard/communications/emailing/compose" className={ui.btnPrimary}>
              {copy.startBlank}
            </Link>
            <Link
              href={emailingTabHref("compose", { pickTemplate: true })}
              className={ui.btnSecondary}
            >
              {copy.startFromTemplate}
            </Link>
          </div>
        </ModuleCard>
      ) : null}

      {pickingTemplate ? (
        <ModuleCard title={copy.pickTemplateTitle} description={copy.pickTemplateHelp}>
          <div className="mb-6 grid gap-4 md:grid-cols-[1fr_220px_auto]">
            <label className={ui.label}>
              {copy.search}
              <input
                className={ui.input}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={copy.searchTemplates}
              />
            </label>
            <label className={ui.label}>
              {copy.category}
              <select
                className={ui.input}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="all">{copy.categoryAll}</option>
                <option value="operational">{copy.operational}</option>
                <option value="financial">{copy.financial}</option>
                <option value="marketing">{copy.marketing}</option>
              </select>
            </label>
            <div className="flex items-end gap-2">
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={busy}
                onClick={() => navigateTo(emailingTabHref("compose"))}
              >
                {copy.cancel}
              </button>
            </div>
          </div>

          {templates.length === 0 ? (
            <div className="grid gap-4">
              <ModuleEmpty title={copy.emptyTemplates} message={copy.emptyTemplatesHelp} />
              <div>
                <Link
                  href="/dashboard/communications/emailing/templates/new"
                  className={ui.btnPrimary}
                >
                  {copy.createTemplate}
                </Link>
              </div>
            </div>
          ) : filteredTemplates.length === 0 ? (
            <ModuleEmpty title={copy.noResults} message={copy.emptyTemplatesHelp} />
          ) : (
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead className={ui.thead}>
                  <tr>
                    <th className={ui.th}>{copy.selectTemplate}</th>
                    <th className={ui.th}>{copy.name}</th>
                    <th className={ui.th}>{copy.subject}</th>
                    <th className={ui.th}>{copy.category}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTemplates.map((template) => (
                    <tr key={template.id} className={ui.tr}>
                      <td className={ui.td}>
                        <input
                          type="radio"
                          name="compose-template"
                          checked={selectedTemplateId === template.id}
                          onChange={() => setSelectedTemplateId(template.id)}
                          aria-label={template.name}
                        />
                      </td>
                      <td className={ui.td}>{template.name}</td>
                      <td className={ui.td}>{template.subject}</td>
                      <td className={ui.td}>{copy[template.category]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {templates.length > 0 ? (
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                className={ui.btnPrimary}
                disabled={busy || !selectedTemplateId}
                onClick={() => void useSelectedTemplate()}
              >
                {copy.useTemplateCompose}
              </button>
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={busy}
                onClick={() => navigateTo(emailingTabHref("compose"))}
              >
                {copy.backToCompose}
              </button>
            </div>
          ) : null}
        </ModuleCard>
      ) : null}

      {tab === "sent" ? (
        <SentHistory campaigns={sentCampaigns} loadError={sentError} />
      ) : null}

      {(tab === "templates" || tab === "drafts") && !pickingTemplate ? (
        <ModuleCard
          title={tab === "templates" ? copy.templatesTitle : copy.draftsTitle}
          description={copy.previewNoSend}
        >
          <div className="mb-6 grid gap-4 md:grid-cols-[1fr_220px_auto]">
            <label className={ui.label}>
              {copy.search}
              <input
                className={ui.input}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tab === "templates" ? copy.searchTemplates : copy.searchDrafts}
              />
            </label>
            <label className={ui.label}>
              {copy.category}
              <select
                className={ui.input}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="all">{copy.categoryAll}</option>
                <option value="operational">{copy.operational}</option>
                <option value="financial">{copy.financial}</option>
                <option value="marketing">{copy.marketing}</option>
              </select>
            </label>
            <div className="flex items-end">
              <Link
                href={
                  tab === "templates"
                    ? "/dashboard/communications/emailing/templates/new"
                    : "/dashboard/communications/emailing/drafts/new"
                }
                className={ui.btnPrimary}
              >
                {tab === "templates" ? copy.createTemplate : copy.createDraft}
              </Link>
            </div>
          </div>

          {tab === "templates" ? (
            filteredTemplates.length === 0 ? (
              <ModuleEmpty
                title={templates.length === 0 ? copy.emptyTemplates : copy.noResults}
                message={copy.emptyTemplatesHelp}
              />
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead className={ui.thead}>
                    <tr>
                      <th className={ui.th}>{copy.name}</th>
                      <th className={ui.th}>{copy.subject}</th>
                      <th className={ui.th}>{copy.category}</th>
                      <th className={ui.th}>{copy.updated}</th>
                      <th className={ui.th}>{copy.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTemplates.map((template) => (
                      <tr key={template.id} className={ui.tr}>
                        <td className={ui.td}>{template.name}</td>
                        <td className={ui.td}>{template.subject}</td>
                        <td className={ui.td}>{copy[template.category]}</td>
                        <td className={ui.td}>{template.updatedAt.slice(0, 16).replace("T", " ")}</td>
                        <td className={ui.td}>
                          <div className="flex flex-wrap gap-2">
                            <Link
                              className={ui.link}
                              href={`/dashboard/communications/emailing/templates/${template.id}`}
                            >
                              {copy.edit}
                            </Link>
                            <button
                              type="button"
                              className={ui.link}
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () => duplicateCommunicationTemplateAction(template.id),
                                  copy.duplicated
                                )
                              }
                            >
                              {copy.duplicate}
                            </button>
                            <Link
                              className={ui.link}
                              href={`/dashboard/communications/emailing/templates/${template.id}/preview`}
                            >
                              {copy.preview}
                            </Link>
                            <Link
                              className={ui.link}
                              href={composeFromTemplateHref(template.id)}
                            >
                              {copy.startFromTemplate}
                            </Link>
                            <button
                              type="button"
                              className={ui.link}
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () => createDraftFromTemplateAction(template.id),
                                  copy.draftCreated
                                )
                              }
                            >
                              {copy.useTemplate}
                            </button>
                            <button
                              type="button"
                              className={ui.link}
                              onClick={() =>
                                setPendingDelete({ kind: "template", id: template.id })
                              }
                            >
                              {copy.delete}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredDrafts.length === 0 ? (
            <ModuleEmpty
              title={drafts.length === 0 ? copy.emptyDrafts : copy.noResults}
              message={copy.emptyDraftsHelp}
            />
          ) : (
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead className={ui.thead}>
                  <tr>
                    <th className={ui.th}>{copy.subject}</th>
                    <th className={ui.th}>{copy.category}</th>
                    <th className={ui.th}>{copy.updated}</th>
                    <th className={ui.th}>{copy.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDrafts.map((draft) => (
                    <tr key={draft.id} className={ui.tr}>
                      <td className={ui.td}>{draft.subject || copy.untitledDraft}</td>
                      <td className={ui.td}>{copy[draft.category]}</td>
                      <td className={ui.td}>{draft.updatedAt.slice(0, 16).replace("T", " ")}</td>
                      <td className={ui.td}>
                        <div className="flex flex-wrap gap-2">
                          <Link
                            className={ui.link}
                            href={`/dashboard/communications/emailing/compose/${draft.id}`}
                          >
                            {copy.openCompose}
                          </Link>
                          <Link
                            className={ui.link}
                            href={`/dashboard/communications/emailing/drafts/${draft.id}`}
                          >
                            {copy.open}
                          </Link>
                          <Link
                            className={ui.link}
                            href={`/dashboard/communications/emailing/drafts/${draft.id}/preview`}
                          >
                            {copy.preview}
                          </Link>
                          <button
                            type="button"
                            className={ui.link}
                            onClick={() => setPendingDelete({ kind: "draft", id: draft.id })}
                          >
                            {copy.delete}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ModuleCard>
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={
            pendingDelete.kind === "template"
              ? copy.deleteTemplateTitle
              : copy.deleteDraftTitle
          }
          body={
            pendingDelete.kind === "template"
              ? copy.deleteTemplateBody
              : copy.deleteDraftBody
          }
          confirmLabel={copy.delete}
          cancelLabel={copy.cancel}
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const target = pendingDelete;
            setPendingDelete(null);
            void runAction(
              () =>
                target.kind === "template"
                  ? deleteCommunicationTemplateAction(target.id)
                  : deleteCommunicationDraftAction(target.id),
              copy.deleted
            );
          }}
        />
      ) : null}
    </ModuleShell>
  );
}
