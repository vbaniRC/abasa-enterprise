import { ComposeWorkspace } from "@/app/dashboard/communications/_components/ComposeWorkspace";
import { MemberComposeShortcutNotice } from "@/app/dashboard/communications/_components/MemberComposeShortcutNotice";
import {
  getCommunicationTemplate,
  listCommunicationTemplates,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { isCommunicationRecordId } from "@/app/dashboard/communications/_lib/emailing-navigation";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { loadDeliveryGate } from "@/app/dashboard/communications/_lib/delivery-actions";
import { resolveMemberComposeShortcut } from "@/app/dashboard/communications/_lib/member-compose-shortcut-server";
import { ModuleAlert, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";

export const dynamic = "force-dynamic";

export default async function ComposePage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  await requireCommunicationsManager();
  const memberParam = searchParams?.member;
  const memberRequested = Array.isArray(memberParam)
    ? Boolean(memberParam[0]?.trim())
    : Boolean(memberParam?.trim());
  const memberShortcut = memberRequested
    ? await resolveMemberComposeShortcut(memberParam)
    : null;
  if (memberShortcut && "code" in memberShortcut) {
    return (
      <MemberComposeShortcutNotice
        code={memberShortcut.code}
        memberId={memberShortcut.memberId}
        displayName={memberShortcut.displayName}
      />
    );
  }
  const [branding, templates, gate] = await Promise.all([
    loadCommunicationBranding(),
    listCommunicationTemplates(),
    loadDeliveryGate(),
  ]);
  const copy = communicationsMessages("en");
  const templateId = Array.isArray(searchParams?.template)
    ? searchParams?.template[0]
    : searchParams?.template;
  const requestedTemplateId =
    memberShortcut && "selection" in memberShortcut
      ? null
      : templateId?.trim() || null;
  const loadedTemplate = requestedTemplateId
    ? isCommunicationRecordId(requestedTemplateId)
      ? await getCommunicationTemplate(requestedTemplateId)
      : { ok: false as const, code: "not_found" }
    : null;

  if (!branding.ok) {
    return (
      <ModuleShell
        eyebrow={copy.eyebrow}
        title={copy.composeTitle}
        description={
          "code" in branding && branding.code === "no_club" ? copy.noClub : copy.description
        }
      >
        {"code" in branding && branding.code === "no_club" ? null : (
          <ModuleAlert tone="danger">{copy.errorLoad}</ModuleAlert>
        )}
      </ModuleShell>
    );
  }

  return (
    <ComposeWorkspace
      key={
        memberShortcut && "selection" in memberShortcut
          ? `member-${memberShortcut.memberId}`
          : "compose"
      }
      branding={branding.branding}
      templates={templates.templates}
      initialTemplateId={
        loadedTemplate?.ok ? loadedTemplate.template.id : requestedTemplateId
      }
      startingTemplate={loadedTemplate?.ok ? loadedTemplate.template : null}
      initialSelection={
        memberShortcut && "selection" in memberShortcut
          ? memberShortcut.selection
          : null
      }
      membersShortcut={
        memberShortcut && "email" in memberShortcut
          ? {
              memberId: memberShortcut.memberId,
              displayName: memberShortcut.displayName,
              email: memberShortcut.email,
            }
          : null
      }
      sendingEnabled={gate.sendingEnabled}
      fromAddress={gate.fromAddress}
      templateError={
        requestedTemplateId && !loadedTemplate?.ok
          ? loadedTemplate?.code ?? "not_found"
          : templates.ok
            ? null
            : "load_failed"
      }
    />
  );
}
