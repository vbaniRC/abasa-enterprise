import { notFound } from "next/navigation";

import { ModuleAlert } from "@/app/dashboard/_components/ModuleShell";
import { MembersCard, MembersShell } from "@/app/dashboard/members/_components/member-ui";
import { readMemberImportIncidentStatus } from "@/app/dashboard/members/import/_lib/incident-actions";
import { IncidentControlForm } from "@/app/dashboard/members/import/incident/IncidentControlForm";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MemberImportIncidentPage() {
  const status = await readMemberImportIncidentStatus();
  if (!status.canAdminister) notFound();

  return (
    <MembersShell
      title="Import availability"
      description="Incident control for member import. Club managers do not use this page."
    >
      <ModuleAlert tone="warning">
        Changing availability does not upload a file and does not import
        members.
      </ModuleAlert>
      <MembersCard title="Incident control" description="Record a reason, then confirm once.">
        <IncidentControlForm
          stopped={status.stopped}
          legacyBlocked={status.legacyBlocked}
        />
      </MembersCard>
    </MembersShell>
  );
}
