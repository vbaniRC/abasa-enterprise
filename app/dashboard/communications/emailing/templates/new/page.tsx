import { CommunicationEditor } from "@/app/dashboard/communications/_components/CommunicationEditor";
import { loadCommunicationBranding } from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { ModuleAlert, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";

export const dynamic = "force-dynamic";

export default async function NewTemplatePage() {
  await requireCommunicationsManager();
  const branding = await loadCommunicationBranding();
  const copy = communicationsMessages("en");

  if (!branding.ok) {
    if ("code" in branding && branding.code === "no_club") {
      return (
        <ModuleShell
          eyebrow={copy.eyebrow}
          title={copy.templatesTitle}
          description={copy.noClub}
        >
          <></>
        </ModuleShell>
      );
    }

    return (
      <ModuleShell
        eyebrow={copy.eyebrow}
        title={copy.templatesTitle}
        description={copy.description}
      >
        <ModuleAlert tone="danger">{copy.errorLoad}</ModuleAlert>
      </ModuleShell>
    );
  }

  return (
    <CommunicationEditor
      kind="template"
      branding={branding.branding}
      initial={{
        name: "",
        category: "operational",
        subject: "",
        htmlBody: "<p></p>",
        brandingEnabled: true,
      }}
    />
  );
}
