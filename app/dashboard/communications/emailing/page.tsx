import { EmailingWorkspace } from "@/app/dashboard/communications/_components/EmailingWorkspace";
import {
  listCommunicationDrafts,
  listCommunicationTemplates,
} from "@/app/dashboard/communications/_lib/actions";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function tabValue(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "compose" || raw === "sent" || raw === "drafts" || raw === "templates") {
    return raw;
  }
  return "templates";
}

export default async function EmailingPage({ searchParams }: PageProps) {
  await requireCommunicationsManager();
  const [templates, drafts] = await Promise.all([
    listCommunicationTemplates(),
    listCommunicationDrafts(),
  ]);

  return (
    <EmailingWorkspace
      initialTab={tabValue(searchParams?.tab)}
      templates={templates.templates}
      drafts={drafts.drafts}
      loadError={templates.ok && drafts.ok ? null : "load_failed"}
    />
  );
}
