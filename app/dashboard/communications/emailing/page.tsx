import { Suspense } from "react";

import { EmailingWorkspace } from "@/app/dashboard/communications/_components/EmailingWorkspace";
import {
  listCommunicationDrafts,
  listCommunicationTemplates,
} from "@/app/dashboard/communications/_lib/actions";
import {
  listSentCampaigns,
  loadDeliveryGate,
  recoverEverydayCommunicationsQueue,
} from "@/app/dashboard/communications/_lib/delivery-actions";
import { closeFinishedE4DGates } from "@/app/dashboard/communications/_lib/e4d-owner-send-action";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { isClubOwnerProfile } from "@/app/dashboard/_lib/authz";
import { resolveEmailingTab } from "@/app/dashboard/communications/_lib/emailing-navigation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

export default async function EmailingPage({ searchParams }: PageProps) {
  const access = await requireCommunicationsManager();
  const showE4DOwnerSend = isClubOwnerProfile(access.profile);
  if (showE4DOwnerSend) {
    await closeFinishedE4DGates();
  }
  await recoverEverydayCommunicationsQueue();
  const [templates, drafts, sent, gate] = await Promise.all([
    listCommunicationTemplates(),
    listCommunicationDrafts(),
    listSentCampaigns(),
    loadDeliveryGate(),
  ]);

  return (
    <Suspense fallback={null}>
      <EmailingWorkspace
        initialTab={resolveEmailingTab(searchParams?.tab)}
        templates={templates.templates}
        drafts={drafts.drafts}
        loadError={
          !templates.ok
            ? templates.code
            : !drafts.ok
              ? "load_failed"
              : null
        }
        sentCampaigns={sent.campaigns}
        sentError={!sent.ok ? sent.code : null}
        showE4DOwnerSend={showE4DOwnerSend}
        sendingEnabled={gate.sendingEnabled}
      />
    </Suspense>
  );
}
