import { Suspense } from "react";

import { EmailingWorkspace } from "@/app/dashboard/communications/_components/EmailingWorkspace";
import {
  listCommunicationDrafts,
  listCommunicationTemplates,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { resolveEmailingTab } from "@/app/dashboard/communications/_lib/emailing-navigation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

export default async function EmailingPage({ searchParams }: PageProps) {
  await requireCommunicationsManager();
  const [templates, drafts] = await Promise.all([
    listCommunicationTemplates(),
    listCommunicationDrafts(),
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
      />
    </Suspense>
  );
}
