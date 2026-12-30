import { Suspense } from "react";

import { EmailingWorkspace } from "@/app/dashboard/communications/_components/EmailingWorkspace";
import {
  listCommunicationDrafts,
  listCommunicationTemplates,
} from "@/app/dashboard/communications/_lib/actions";
import { listSentCampaigns } from "@/app/dashboard/communications/_lib/delivery-actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { resolveEmailingTab } from "@/app/dashboard/communications/_lib/emailing-navigation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

export default async function EmailingPage({ searchParams }: PageProps) {
  await requireCommunicationsManager();
  const [templates, drafts, sent] = await Promise.all([
    listCommunicationTemplates(),
    listCommunicationDrafts(),
    listSentCampaigns(),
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
      />
    </Suspense>
  );
}
