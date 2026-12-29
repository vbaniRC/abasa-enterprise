import { notFound } from "next/navigation";

import { PreviewPageClient } from "@/app/dashboard/communications/_components/PreviewPageClient";
import {
  getCommunicationTemplate,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";

export const dynamic = "force-dynamic";

export default async function TemplatePreviewPage({
  params,
}: {
  params: { id: string };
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
    <PreviewPageClient
      subject={template.template.subject}
      htmlBody={template.template.htmlBody}
      brandingEnabled={template.template.brandingEnabled}
      branding={branding.branding}
    />
  );
}
