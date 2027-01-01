"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { ConfirmDialog } from "@/app/dashboard/communications/_components/ConfirmDialog";
import { EmailPreview } from "@/app/dashboard/communications/_components/EmailPreview";
import { LocaleSwitch } from "@/app/dashboard/communications/_components/LocaleSwitch";
import { RecipientPicker } from "@/app/dashboard/communications/_components/RecipientPicker";
import { RichTextEditor } from "@/app/dashboard/communications/_components/RichTextEditor";
import type { CommunicationBranding, CommunicationTemplateRecord } from "@/app/dashboard/communications/_lib/actions";
import {
  loadComposeReplyReadiness,
  prepareCommunicationCampaignAction,
  previewCommunicationPersonalization,
  previewCommunicationRecipients,
  saveCommunicationComposeAction,
  type ComposeDraftRecord,
} from "@/app/dashboard/communications/_lib/compose-actions";
import { confirmCommunicationSendAction } from "@/app/dashboard/communications/_lib/delivery-actions";
import type { EverydaySendPhase } from "@/lib/communications/e5-send";
import {
  communicationsErrorMessage,
  communicationsMessages,
  resolveCommunicationsLocale,
  type CommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";
import { memberComposeSelectionIsIsolated } from "@/app/dashboard/communications/_lib/member-compose-shortcut";
import {
  emptyRecipientSelection,
  type PersonalizationParentOption,
  type RecipientPreview,
  type RecipientSelection,
  type ResolvedRecipient,
} from "@/app/dashboard/communications/_lib/recipients";
import {
  consumePreviewScroll,
  nextPreviewScrollSeq,
  shouldApplyPreviewScroll,
} from "@/app/dashboard/communications/_lib/preview-scroll";
import {
  personalizationPreviewIdentity,
  recipientPreviewInputsMatch,
  shouldApplyInspectionResult,
  type RecipientPreviewInputs,
} from "@/app/dashboard/communications/_lib/recipient-ux";

const LOCALE_KEY = "abasa-communications-locale";

function classificationLabel(
  copy: ReturnType<typeof communicationsMessages>,
  value: ResolvedRecipient["classification"]
) {
  if (value === "missing_email") return copy.classificationMissing;
  if (value === "invalid_email") return copy.classificationInvalid;
  if (value === "duplicate") return copy.classificationDuplicate;
  if (value === "suppressed") return copy.classificationSuppressed;
  if (value === "unsubscribed") return copy.classificationUnsubscribed;
  if (value === "preference") return copy.classificationPreference;
  return copy.classificationEligible;
}

export function ComposeWorkspace({
  branding,
  templates,
  draft,
  initialTemplateId,
  startingTemplate: providedTemplate,
  templateError,
  initialSelection = null,
  membersShortcut = null,
  sendingEnabled = false,
  fromAddress = null,
}: {
  branding: CommunicationBranding;
  templates: CommunicationTemplateRecord[];
  draft?: ComposeDraftRecord | null;
  initialTemplateId?: string | null;
  startingTemplate?: CommunicationTemplateRecord | null;
  templateError?: string | null;
  initialSelection?: RecipientSelection | null;
  membersShortcut?: {
    memberId: number;
    displayName: string;
    email: string;
  } | null;
  sendingEnabled?: boolean;
  fromAddress?: string | null;
}) {
  const router = useRouter();
  const startingTemplate =
    providedTemplate ??
    (templateError ? null : templates.find((item) => item.id === initialTemplateId) ?? null);
  const [locale, setLocale] = useState<CommunicationsLocale>("en");
  const [draftId, setDraftId] = useState(draft?.id ?? null);
  const [templateId, setTemplateId] = useState(
    draft?.templateId ?? startingTemplate?.id ?? ""
  );
  const [category, setCategory] = useState<"operational" | "financial" | "marketing">(
    draft?.category ?? startingTemplate?.category ?? "operational"
  );
  const [replyMode, setReplyMode] = useState(draft?.replyMode ?? "reply_enabled");
  const [subject, setSubject] = useState(
    draft?.subject ?? startingTemplate?.subject ?? ""
  );
  const [htmlBody, setHtmlBody] = useState(
    draft?.htmlBody ?? startingTemplate?.htmlBody ?? "<p></p>"
  );
  const [brandingEnabled, setBrandingEnabled] = useState(
    draft?.brandingEnabled ?? startingTemplate?.brandingEnabled ?? true
  );
  const [selection, setSelection] = useState<RecipientSelection>(
    draft?.recipientSelection ?? initialSelection ?? emptyRecipientSelection()
  );
  const [preview, setPreview] = useState<RecipientPreview | null>(null);
  const [personalizationParents, setPersonalizationParents] = useState<
    PersonalizationParentOption[]
  >([]);
  const [inspected, setInspected] = useState<ResolvedRecipient | null>(null);
  const [personalization, setPersonalization] = useState<{
    subject: string;
    htmlBody: string;
    usedNeutralMemberFallback: boolean;
  } | null>(null);
  const [replyReady, setReplyReady] = useState(false);
  const inspectSeq = useRef(0);
  const reviewSeq = useRef(0);
  const reviewOwner = useRef(0);
  const prepareOwner = useRef(false);
  const emailPreviewRef = useRef<HTMLDivElement | null>(null);
  const recipientPreviewRef = useRef<HTMLDivElement | null>(null);
  const previewScrollSeq = useRef(0);
  const pendingEmailPreviewScrollSeq = useRef<number | null>(null);
  const pendingRecipientScrollSeq = useRef<number | null>(null);
  const previewInputs = useRef<RecipientPreviewInputs | null>(null);
  const latestInputs = useRef<RecipientPreviewInputs>({
    category,
    replyMode,
    selection,
  });
  latestInputs.current = { category, replyMode, selection };
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sendLocked, setSendLocked] = useState(false);
  const [sendPhase, setSendPhase] = useState<EverydaySendPhase | null>(null);
  const [sentCampaignId, setSentCampaignId] = useState<string | null>(null);
  const sendInFlight = useRef(false);
  const [previewAnnouncement, setPreviewAnnouncement] = useState({
    id: 0,
    text: "",
  });

  const copy = communicationsMessages(locale);
  const error = errorCode
    ? communicationsErrorMessage(errorCode, locale)
    : templateError
      ? communicationsErrorMessage(templateError, locale)
      : null;
  const senderLabel = fromAddress
    ? `${branding.displayName} <${fromAddress}>`
    : branding.displayName;

  function phaseMessage(phase: EverydaySendPhase) {
    if (phase === "processing") return copy.sendProcessing;
    if (phase === "sent") return copy.sendAccepted;
    if (phase === "delivered") return copy.sendDelivered;
    if (phase === "failed") return copy.sendFailed;
    return copy.sendQueued;
  }

  async function confirmSend() {
    if (sendInFlight.current || sendLocked || !sendingEnabled) return;
    sendInFlight.current = true;
    setBusy(true);
    setConfirmOpen(false);
    setErrorCode(null);
    setNotice(null);
    try {
      const savedId = await saveDraft({ navigate: false });
      setBusy(true);
      if (!savedId) return;
      const result = await confirmCommunicationSendAction(savedId);
      if (!result.ok) {
        setErrorCode(result.code ?? "save_failed");
        return;
      }
      setSendLocked(true);
      setSentCampaignId(result.campaignId);
      setSendPhase(result.phase);
      setNotice(phaseMessage(result.phase));
    } catch {
      setErrorCode("save_failed");
    } finally {
      sendInFlight.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_KEY);
    if (stored) setLocale(resolveCommunicationsLocale(stored));
    void loadComposeReplyReadiness().then((result) => {
      if (result.ok) setReplyReady(result.replyReady);
    });
  }, []);

  useEffect(() => {
    reviewSeq.current += 1;
    inspectSeq.current += 1;
    previewInputs.current = null;
    pendingRecipientScrollSeq.current = null;
    pendingEmailPreviewScrollSeq.current = null;
    setPreview(null);
    setInspected(null);
    setPersonalization(null);
    if (reviewOwner.current !== 0) {
      reviewOwner.current = 0;
      if (!prepareOwner.current) setBusy(false);
    }
  }, [category, replyMode, selection]);

  useEffect(() => {
    if (!membersShortcut || draft) return;
    void reviewRecipients();
    // Shortcut compose starts with one server-resolved member and should show that recipient.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersShortcut?.memberId, draft?.id]);

  useEffect(() => {
    if (selection.memberIds.length !== 1) return;
    if (!/\{\{\s*parent_(?:first|last)_name\s*\}\}/.test(`${subject}\n${htmlBody}`)) {
      return;
    }
    void reviewRecipients();
    // Re-resolve parent placeholders after the personalization parent changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection.personalizationParentId]);

  const selectedTemplate = useMemo(
    () => templates.find((item) => item.id === templateId) ?? null,
    [templates, templateId]
  );

  function clearStalePersonalizationParent(submittedParentId: number | null) {
    if (latestInputs.current.selection.personalizationParentId !== submittedParentId) {
      return;
    }
    setSelection((current) =>
      current.personalizationParentId !== submittedParentId
        ? current
        : { ...current, personalizationParentId: null }
    );
    setPersonalizationParents([]);
    setNotice(copy.personalizeParentCleared);
  }

  async function saveDraft(options?: { navigate?: boolean }) {
    setBusy(true);
    setErrorCode(null);
    setNotice(null);
    try {
      const result = await saveCommunicationComposeAction({
        draftId,
        templateId: templateId || null,
        category,
        replyMode,
        subject,
        htmlBody,
        brandingEnabled,
        selection,
      });
      if (!result.ok || !("draftId" in result) || !result.draftId) {
        if ("draftId" in result && result.draftId) {
          setDraftId(result.draftId);
        }
        const code = !result.ok && "code" in result ? result.code : "save_failed";
        setErrorCode(code);
        if (code === "invalid_personalization_parent") {
          clearStalePersonalizationParent(selection.personalizationParentId ?? null);
        }
        return null;
      }
      setDraftId(result.draftId);
      setNotice(copy.saved);
      if (options?.navigate !== false && draft?.id !== result.draftId) {
        router.replace(`/dashboard/communications/emailing/compose/${result.draftId}`);
      }
      return result.draftId;
    } catch {
      setErrorCode("save_failed");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function reviewRecipients(options?: { scrollOnSuccess?: boolean }) {
    const requested = { category, replyMode, selection };
    const seq = reviewSeq.current + 1;
    reviewSeq.current = seq;
    reviewOwner.current = seq;
    inspectSeq.current += 1;
    const scrollSeq = options?.scrollOnSuccess
      ? nextPreviewScrollSeq(previewScrollSeq.current)
      : null;
    if (scrollSeq != null) {
      previewScrollSeq.current = scrollSeq;
      pendingEmailPreviewScrollSeq.current = null;
    }
    pendingRecipientScrollSeq.current = null;
    setInspected(null);
    setPersonalization(null);
    setBusy(true);
    setErrorCode(null);
    try {
      const result = await previewCommunicationRecipients(requested);
      if (seq !== reviewSeq.current) return;
      if (!recipientPreviewInputsMatch(requested, latestInputs.current)) return;
      if (!result.ok || !("preview" in result)) {
        pendingRecipientScrollSeq.current = null;
        const code = !result.ok && "code" in result ? result.code : "load_failed";
        setErrorCode(code);
        if (code === "invalid_personalization_parent") {
          clearStalePersonalizationParent(requested.selection.personalizationParentId ?? null);
        }
        return;
      }
      previewInputs.current = requested;
      setPreview(result.preview);
      setPersonalizationParents(result.preview.personalizationParents);
      setInspected(null);
      setPersonalization(null);
      if (
        scrollSeq != null &&
        shouldApplyPreviewScroll(scrollSeq, previewScrollSeq.current)
      ) {
        pendingRecipientScrollSeq.current = scrollSeq;
      }
    } catch {
      if (seq !== reviewSeq.current) return;
      pendingRecipientScrollSeq.current = null;
      setErrorCode("load_failed");
    } finally {
      if (reviewOwner.current === seq) {
        reviewOwner.current = 0;
        if (!prepareOwner.current) setBusy(false);
      }
    }
  }

  function revealEmailPreview() {
    setShowEmailPreview((current) => {
      const next = !current;
      const seq = nextPreviewScrollSeq(previewScrollSeq.current);
      previewScrollSeq.current = seq;
      pendingRecipientScrollSeq.current = null;
      pendingEmailPreviewScrollSeq.current = next ? seq : null;
      return next;
    });
  }

  async function inspect(recipient: ResolvedRecipient) {
    const snapshot = previewInputs.current;
    if (
      !snapshot ||
      !recipientPreviewInputsMatch(snapshot, { category, replyMode, selection })
    ) {
      inspectSeq.current += 1;
      setInspected(null);
      setPersonalization(null);
      setErrorCode("load_failed");
      return;
    }
    const seq = inspectSeq.current + 1;
    inspectSeq.current = seq;
    setErrorCode(null);
    setInspected(null);
    setPersonalization(null);
    try {
      const result = await previewCommunicationPersonalization({
        subject,
        htmlBody,
        recipientKey: recipient.key,
        category: snapshot.category,
        replyMode: snapshot.replyMode,
        selection: snapshot.selection,
        brandingEnabled,
      });
      if (!shouldApplyInspectionResult(seq, inspectSeq.current)) return;
      if (
        !result.ok ||
        !("preview" in result) ||
        !("values" in result.preview) ||
        !("recipient" in result.preview) ||
        result.preview.recipient.key !== recipient.key
      ) {
        setInspected(null);
        setPersonalization(null);
        setErrorCode(!result.ok && "code" in result ? result.code : "load_failed");
        return;
      }
      setInspected(recipient);
      setPersonalization({
        subject: result.preview.subject,
        htmlBody: result.preview.htmlBody,
        usedNeutralMemberFallback: result.preview.values.usedNeutralMemberFallback,
      });
    } catch {
      if (!shouldApplyInspectionResult(seq, inspectSeq.current)) return;
      setInspected(null);
      setPersonalization(null);
      setErrorCode("load_failed");
    }
  }

  async function prepare() {
    const savedId = await saveDraft();
    if (!savedId) return;
    prepareOwner.current = true;
    setBusy(true);
    setErrorCode(null);
    try {
      const result = await prepareCommunicationCampaignAction(savedId);
      if (!result.ok) {
        setErrorCode("code" in result ? result.code : "save_failed");
        return;
      }
      setNotice(copy.campaignPrepared);
      await reviewRecipients();
    } catch {
      setErrorCode("save_failed");
    } finally {
      prepareOwner.current = false;
      if (reviewOwner.current === 0) setBusy(false);
    }
  }

  useLayoutEffect(() => {
    if (!showEmailPreview) {
      pendingEmailPreviewScrollSeq.current = null;
      return;
    }
    const result = consumePreviewScroll({
      pendingSeq: pendingEmailPreviewScrollSeq.current,
      latestSeq: previewScrollSeq.current,
      target: emailPreviewRef.current,
    });
    pendingEmailPreviewScrollSeq.current = result.pendingSeq;
    if (!result.scrolled) return;
    setPreviewAnnouncement((current) => ({
      id: current.id + 1,
      text: copy.emailPreviewReady,
    }));
  }, [showEmailPreview, copy.emailPreviewReady]);

  useLayoutEffect(() => {
    if (!preview) {
      pendingRecipientScrollSeq.current = null;
      return;
    }
    const result = consumePreviewScroll({
      pendingSeq: pendingRecipientScrollSeq.current,
      latestSeq: previewScrollSeq.current,
      target: recipientPreviewRef.current,
    });
    pendingRecipientScrollSeq.current = result.pendingSeq;
    if (!result.scrolled) return;
    setPreviewAnnouncement((current) => ({
      id: current.id + 1,
      text: copy.recipientPreviewReady,
    }));
  }, [preview, copy.recipientPreviewReady]);

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={copy.composeTitle}
      description={sendingEnabled ? copy.sendReadyPhase : copy.noSendPhase}
      backHref="/dashboard/communications/emailing?tab=compose"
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
      <p className="sr-only" role="status" aria-live="polite">
        {previewAnnouncement.text ? (
          <span key={previewAnnouncement.id}>{previewAnnouncement.text}</span>
        ) : null}
      </p>
      {error ? <ModuleAlert tone="danger">{error}</ModuleAlert> : null}
      {notice ? <ModuleAlert tone="success">{notice}</ModuleAlert> : null}
      {sendPhase ? (
        <ModuleAlert tone={sendPhase === "failed" ? "danger" : "success"}>
          {phaseMessage(sendPhase)} {copy.leaveComposeSafe}
        </ModuleAlert>
      ) : null}
      {sendingEnabled ? null : (
        <ModuleAlert tone="warning">{copy.sendingDisabled}</ModuleAlert>
      )}
      {membersShortcut ? (
        <ModuleAlert tone="success">
          {memberComposeSelectionIsIsolated(selection, membersShortcut.memberId) ? (
            <>
              {copy.memberShortcutSelected}: {membersShortcut.displayName} · {membersShortcut.email}
              {" · "}
            </>
          ) : null}
          <Link className={ui.link} href="/dashboard/members">
            {copy.memberShortcutBackToMembers}
          </Link>
          {" · "}
          <Link
            className={ui.link}
            href={`/dashboard/members/${membersShortcut.memberId}/edit`}
          >
            {copy.memberShortcutEditMember}
          </Link>
        </ModuleAlert>
      ) : null}

      <ModuleCard title={copy.composeTitle}>
        <div className="grid gap-4">
          <label className={ui.label}>
            {copy.templateSelect}
            <select
              className={ui.input}
              value={templateId}
              onChange={(event) => setTemplateId(event.target.value)}
            >
              <option value="">{copy.templateNone}</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </label>
          {selectedTemplate ? (
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => {
                setCategory(selectedTemplate.category);
                setSubject(selectedTemplate.subject);
                setHtmlBody(selectedTemplate.htmlBody);
                setBrandingEnabled(selectedTemplate.brandingEnabled);
              }}
            >
              {copy.applyTemplate}
            </button>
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
              onChange={(event) =>
                setCategory(
                  event.target.value === "financial" || event.target.value === "marketing"
                    ? event.target.value
                    : "operational"
                )
              }
            >
              <option value="operational">{copy.operational}</option>
              <option value="financial">{copy.financial}</option>
              <option value="marketing">{copy.marketing}</option>
            </select>
          </label>
          <label className={ui.label}>
            {copy.replyMode}
            <select
              className={ui.input}
              value={replyMode}
              onChange={(event) =>
                setReplyMode(event.target.value === "no_reply" ? "no_reply" : "reply_enabled")
              }
            >
              <option value="reply_enabled">{copy.replyEnabled}</option>
              <option value="no_reply">{copy.noReply}</option>
            </select>
          </label>
          <p className="text-sm text-content-muted">{copy.replyReadyHelp}</p>
          {replyMode === "reply_enabled" && !replyReady ? (
            <ModuleAlert tone="warning">{copy.replyNotReady}</ModuleAlert>
          ) : null}
          {personalizationParents.length > 0 &&
          /\{\{\s*parent_(?:first|last)_name\s*\}\}/.test(`${subject}\n${htmlBody}`) ? (
            <label className="grid gap-2 text-sm text-content">
              <span className="font-medium text-heading">{copy.personalizeUsingParent}</span>
              <span className="text-content-muted">{copy.personalizeUsingParentHelp}</span>
              {personalizationParents.length === 1 ? (
                <span>
                  {copy.personalizeSoleParent}{" "}
                  {personalizationParents[0].firstName}{" "}
                  {personalizationParents[0].lastName}
                </span>
              ) : (
                <select
                  className={ui.input}
                  disabled={busy}
                  value={selection.personalizationParentId ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSelection({
                      ...selection,
                      personalizationParentId: value ? Number(value) : null,
                    });
                  }}
                >
                  <option value="">{copy.personalizeNoParent}</option>
                  {personalizationParents.map((parent) => (
                    <option key={parent.id} value={parent.id}>
                      {parent.firstName} {parent.lastName}
                    </option>
                  ))}
                </select>
              )}
            </label>
          ) : null}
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
            <p id="compose-body-label" className={ui.label}>
              {copy.body}
            </p>
            <RichTextEditor
              value={htmlBody}
              onChange={setHtmlBody}
              copy={copy}
              labelledBy="compose-body-label"
            />
          </div>
        </div>
      </ModuleCard>

      <ModuleCard title={copy.recipients}>
        <RecipientPicker
          copy={copy}
          selection={selection}
          onChange={(next) => {
            const sameMember =
              next.memberIds.length === 1 &&
              selection.memberIds.length === 1 &&
              next.memberIds[0] === selection.memberIds[0];
            setSelection({
              ...next,
              personalizationParentId: sameMember ? next.personalizationParentId : null,
            });
            if (!sameMember) setPersonalizationParents([]);
          }}
        />
        <div className="mt-4">
          <button
            type="button"
            className={ui.btnSecondary}
            disabled={busy}
            onClick={() => void reviewRecipients({ scrollOnSuccess: true })}
          >
            {copy.resolveRecipients}
          </button>
        </div>
      </ModuleCard>

      {preview ? (
        <div
          ref={recipientPreviewRef}
          id="compose-recipient-preview"
          className="scroll-mt-4"
        >
          <ModuleCard
            title={copy.recipientPreview}
            description={sendingEnabled ? copy.sendReadyPhase : copy.noSendPhase}
          >
          <div className="grid gap-2 text-sm text-content">
            <p>
              {copy.totalSelected}: {preview.selectedEntityCount}
            </p>
            <p>
              {copy.uniqueEligible}: {preview.uniqueEligibleCount}
            </p>
            <p>
              {copy.excludedRecipients}: {preview.excludedCount}
            </p>
            <p>
              {copy.sharedAddresses}: {preview.sharedAddressCount}
            </p>
            <p>
              {copy.relatedMembers}: {preview.relatedMemberCount}
            </p>
            <p>
              {copy.category}: {copy[preview.category]}
            </p>
            <p>
              {copy.replyMode}:{" "}
              {preview.replyMode === "no_reply" ? copy.noReply : copy.replyEnabled}
            </p>
          </div>
          <div className={`${ui.tableWrap} mt-4`}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.recipientName}</th>
                  <th className={ui.th}>Email</th>
                  <th className={ui.th}>{copy.actions}</th>
                </tr>
              </thead>
              <tbody>
                {preview.recipients.map((recipient) => (
                  <tr key={recipient.key} className={ui.tr}>
                    <td className={ui.td}>{recipient.displayName}</td>
                    <td className={ui.td}>
                      {recipient.emailNormalized ?? classificationLabel(copy, recipient.classification)}
                    </td>
                    <td className={ui.td}>
                      <button
                        type="button"
                        className={ui.link}
                        disabled={busy}
                        onClick={() => void inspect(recipient)}
                      >
                        {copy.inspectRecipient}: {classificationLabel(copy, recipient.classification)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ModuleCard>
        </div>
      ) : null}

      {inspected && personalization ? (
        <ModuleCard title={copy.personalizationPreview}>
          <p className="mb-3 text-sm text-heading">
            {copy.previewFor}:{" "}
            {personalizationPreviewIdentity(inspected, copy.classificationMissing)}
          </p>
          <p className="mb-3 text-sm text-content-muted">
            {classificationLabel(copy, inspected.classification)}
          </p>
          {inspected.classification === "duplicate" ? (
            <p className="mb-3 text-sm text-content-muted">{copy.duplicateNoSecondSend}</p>
          ) : null}
          {inspected.sharedAddress || inspected.relatedMemberIds.length > 1 ? (
            <p className="mb-3 text-sm text-content-muted">{copy.neutralFallback}</p>
          ) : null}
          <p className="text-sm text-heading">{personalization.subject}</p>
          <div
            className="prose mt-3 max-w-none text-sm"
            dangerouslySetInnerHTML={{ __html: personalization.htmlBody }}
          />
          {inspected.relatedMemberNames.length > 0 ? (
            <p className="mt-3 text-sm text-content-muted">
              {copy.relatedMembers}: {inspected.relatedMemberNames.join(", ")}
            </p>
          ) : null}
        </ModuleCard>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={busy}
          onClick={() => void saveDraft()}
        >
          {copy.saveDraft}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          disabled={busy}
          onClick={() => void prepare()}
        >
          {copy.prepareCampaign}
        </button>
        <button
          type="button"
          className={`${ui.btnSecondary} disabled:cursor-not-allowed disabled:opacity-40`}
          disabled={busy || sendLocked || !sendingEnabled || !preview}
          aria-disabled={busy || sendLocked || !sendingEnabled || !preview}
          title={sendingEnabled ? copy.confirmSending : copy.sendingDisabled}
          onClick={() => {
            if (!sendingEnabled || !preview || sendLocked) return;
            if (!showEmailPreview) revealEmailPreview();
            setConfirmOpen(true);
          }}
        >
          {copy.confirmSending}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() => revealEmailPreview()}
        >
          {copy.preview}
        </button>
      </div>

      {showEmailPreview ? (
        <div
          ref={emailPreviewRef}
          id="compose-email-preview"
          className="scroll-mt-4"
        >
        <ModuleCard title={copy.previewTitle} description={copy.sendReview}>
          <div className="mb-3 grid gap-1 text-sm text-content">
            <p>
              {copy.subject}: {subject || "—"}
            </p>
            <p>
              {copy.senderIdentity}: {senderLabel}
            </p>
            <p>
              {copy.uniqueEligible}: {preview?.uniqueEligibleCount ?? 0}
            </p>
            {preview && preview.excludedCount > 0 ? (
              <p>
                {copy.excludedRecipients}: {preview.excludedCount}
              </p>
            ) : null}
          </div>
          <EmailPreview
            subject={subject}
            htmlBody={htmlBody}
            brandingEnabled={brandingEnabled}
            branding={branding}
            copy={copy}
          />
        </ModuleCard>
        </div>
      ) : null}

      {sentCampaignId ? (
        <p className="text-sm">
          <a
            className={ui.link}
            href={`/dashboard/communications/emailing/sent/${sentCampaignId}`}
          >
            {copy.inspectCampaign}
          </a>
          {" · "}
          <a className={ui.link} href="/dashboard/communications/emailing?tab=sent">
            {copy.viewSentHistory}
          </a>
        </p>
      ) : null}

      {confirmOpen ? (
        <ConfirmDialog
          title={copy.readyToSend}
          body={`${copy.readyToSendBody} ${copy.subject}: ${subject || "—"}. ${copy.senderIdentity}: ${senderLabel}. ${copy.uniqueEligible}: ${preview?.uniqueEligibleCount ?? 0}.`}
          confirmLabel={copy.confirmSend}
          cancelLabel={copy.cancelSend}
          busy={busy}
          onCancel={() => {
            if (!busy) setConfirmOpen(false);
          }}
          onConfirm={() => {
            void confirmSend();
          }}
        />
      ) : null}
    </ModuleShell>
  );
}
