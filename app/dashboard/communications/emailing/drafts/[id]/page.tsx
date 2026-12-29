import { notFound } from "next/navigation";

import { CommunicationEditor } from "@/app/dashboard/communications/_components/CommunicationEditor";
import {
  getCommunicationDraft,
  loadCommunicationBranding,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";

export const dynamic = "force-dynamic";

export default async function EditDraftPage({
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
    <CommunicationEditor
      kind="draft"
      recordId={draft.draft.id}
      branding={branding.branding}
      initial={{
        name: "",
        category: draft.draft.category,
        subject: draft.draft.subject,
        htmlBody: draft.draft.htmlBody,
        brandingEnabled: draft.draft.brandingEnabled,
      }}
    />
  );
}
