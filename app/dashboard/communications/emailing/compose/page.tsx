import { ComposeWorkspace } from "@/app/dashboard/communications/_components/ComposeWorkspace";
import {
  listCommunicationTemplates,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { ModuleAlert, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";

export const dynamic = "force-dynamic";

export default async function ComposePage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  await requireCommunicationsManager();
  const [branding, templates] = await Promise.all([
    loadCommunicationBranding(),
    listCommunicationTemplates(),
  ]);
  const copy = communicationsMessages("en");
  const templateId = Array.isArray(searchParams?.template)
    ? searchParams?.template[0]
    : searchParams?.template;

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
      branding={branding.branding}
      templates={templates.templates}
      initialTemplateId={templateId ?? null}
    />
  );
}
