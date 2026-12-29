import { notFound } from "next/navigation";

import { PreviewPageClient } from "@/app/dashboard/communications/_components/PreviewPageClient";
import {
  getCommunicationDraft,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";

export const dynamic = "force-dynamic";

export default async function DraftPreviewPage({
  params,
}: {
  params: { id: string };
}) {
  await requireCommunicationsManager();
  const [draft, branding] = await Promise.all([
    getCommunicationDraft(params.id),
    loadCommunicationBranding(),
  ]);

  if (!draft.ok || !branding.ok) {
    notFound();
  }

  return (
    <PreviewPageClient
      subject={draft.draft.subject}
      htmlBody={draft.draft.htmlBody}
      brandingEnabled={draft.draft.brandingEnabled}
      branding={branding.branding}
    />
  );
}
