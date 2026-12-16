import Link from "next/link";
import { notFound } from "next/navigation";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { ParentEditor } from "@/app/dashboard/parents/_components/ParentEditor";
import {
  getClubParent,
  getParentManagementStatus,
} from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import {
  isFailure,
  PARENT_RELATION_OPTIONS,
} from "@/app/dashboard/parents/_lib/parent-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

function relationLabel(relation: string | null) {
  return (
    PARENT_RELATION_OPTIONS.find((option) => option.value === relation)?.label ??
    "Parent"
  );
}

export default async function EditParentPage({ params }: PageProps) {
  const [loaded, status] = await Promise.all([
    getClubParent(params.id),
    getParentManagementStatus(),
  ]);

  if (isFailure(loaded)) {
    if (
      loaded.message === PARENT_MANAGEMENT_PREPARED_MESSAGE ||
      loaded.message === "Unable to load parent." ||
      loaded.message === "Unable to load linked members."
    ) {
      return (
        <ModuleShell
          eyebrow="Parents"
          title="Parent"
          description="Parent contact details for this club."
          backHref="/dashboard/parents"
        >
          <ModuleCard title="Parent management">
            <p className="text-content-muted">{loaded.message}</p>
          </ModuleCard>
        </ModuleShell>
      );
    }

    notFound();
  }

  const parent = loaded.parent;

  return (
    <ModuleShell
      eyebrow="Parents"
      title={`${parent.firstName} ${parent.lastName}`}
      description="Edit this club's parent contact. Club assignment stays on the server."
      backHref="/dashboard/parents"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <ModuleCard title="Contact">
          <ParentEditor
            parentId={parent.id}
            firstName={parent.firstName}
            lastName={parent.lastName}
            email={parent.email}
            phone={parent.phone}
            canWrite={status.canWrite}
          />
        </ModuleCard>
        <ModuleCard
          title="Linked members"
          description="Unlink a member from that member's Parents page. The parent contact stays."
        >
          {parent.linkedMembers.length === 0 ? (
            <p className="text-sm text-content-subtle">No linked members.</p>
          ) : (
            <ul className="space-y-3">
              {parent.linkedMembers.map((member) => (
                <li key={member.memberId}>
                  <Link
                    href={`/dashboard/members/${member.memberId}`}
                    className={ui.link}
                  >
                    {member.firstName} {member.lastName}
                  </Link>
                  <p className="text-sm text-content-muted">
                    {relationLabel(member.relation)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm">
            <Link href={`/dashboard/parents/${parent.id}/children`} className={ui.link}>
              Open linked members
            </Link>
          </p>
        </ModuleCard>
      </div>
    </ModuleShell>
  );
}
