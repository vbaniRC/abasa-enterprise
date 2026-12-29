import { notFound } from "next/navigation";

import { CommunicationEditor } from "@/app/dashboard/communications/_components/CommunicationEditor";
import {
  getCommunicationTemplate,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";

export const dynamic = "force-dynamic";

export default async function EditTemplatePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  await requireCommunicationsManager();
  const [template, branding] = await Promise.all([
    getCommunicationTemplate(params.id),
    loadCommunicationBranding(),
  ]);

  if (!template.ok || !branding.ok) {
    notFound();
  }

  return (
    <CommunicationEditor
      kind="template"
      recordId={template.template.id}
      branding={branding.branding}
      initialWarning={
        (Array.isArray(searchParams?.warning)
          ? searchParams?.warning[0]
          : searchParams?.warning) === "branding"
          ? "branding"
          : null
      }
      initial={{
        name: template.template.name,
        category: template.template.category,
        subject: template.template.subject,
        htmlBody: template.template.htmlBody,
        brandingEnabled: template.template.brandingEnabled,
      }}
    />
  );
}
