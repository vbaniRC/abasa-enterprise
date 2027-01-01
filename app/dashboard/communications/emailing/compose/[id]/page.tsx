import { notFound } from "next/navigation";

import { ComposeWorkspace } from "@/app/dashboard/communications/_components/ComposeWorkspace";
import {
  listCommunicationTemplates,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { getComposeDraft } from "@/app/dashboard/communications/_lib/compose-actions";
import { loadDeliveryGate } from "@/app/dashboard/communications/_lib/delivery-actions";

export const dynamic = "force-dynamic";

export default async function ComposeDraftPage({
  params,
}: {
  params: { id: string };
}) {
  await requireCommunicationsManager();
  const [draft, branding, templates, gate] = await Promise.all([
    getComposeDraft(params.id),
    loadCommunicationBranding(),
    listCommunicationTemplates(),
    loadDeliveryGate(),
  ]);

  if (!draft.ok || !branding.ok) {
    notFound();
  }

  return (
    <ComposeWorkspace
      branding={branding.branding}
      templates={templates.templates}
      draft={draft.draft}
      sendingEnabled={gate.sendingEnabled}
      fromAddress={gate.fromAddress}
    />
  );
}
