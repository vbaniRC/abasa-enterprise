import Link from "next/link";
import { notFound } from "next/navigation";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { DeleteParentButton } from "@/app/dashboard/parents/_components/DeleteParentButton";
import { ParentChildrenManager } from "@/app/dashboard/parents/_components/ParentChildrenManager";
import { ParentEditor } from "@/app/dashboard/parents/_components/ParentEditor";
import {
  getClubParent,
  getParentManagementStatus,
} from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import { isFailure } from "@/app/dashboard/parents/_lib/parent-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

export default async function EditParentPage({ params }: PageProps) {
  const [loaded, status] = await Promise.all([
    getClubParent(params.id),
    getParentManagementStatus(),
  ]);

  if (isFailure(loaded)) {
    if (loaded.message === "Parent not found.") {
      notFound();
    }

    return (
      <ModuleShell
        eyebrow="Parents"
        title="Parent"
        description="Parent contact details for this club."
        backHref="/dashboard/parents"
      >
        <ModuleCard title="Parent management">
          <p className="text-content-muted">
            {loaded.message === PARENT_MANAGEMENT_PREPARED_MESSAGE
              ? PARENT_MANAGEMENT_PREPARED_MESSAGE
              : loaded.message}
          </p>
        </ModuleCard>
      </ModuleShell>
    );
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
          title="Linked children"
          description="Relationships stay inside this club. Unlinking keeps the parent profile."
        >
          <ParentChildrenManager
            parentId={parent.id}
            linkedMembers={parent.linkedMembers}
            canWrite={status.canWrite}
          />
        </ModuleCard>
        <ModuleCard
          title="Family finances"
          description="Authorized club administration only. Parent self-service is a later phase."
        >
          <Link href={`/dashboard/payments/family/${parent.id}`} className={ui.link}>
            Open family financial view
          </Link>
        </ModuleCard>
        <ModuleCard title="Delete parent">
          <DeleteParentButton
            parentId={parent.id}
            parentName={`${parent.firstName} ${parent.lastName}`.trim()}
            linkedMemberCount={parent.relationshipCount}
            visibleLinkedMemberCount={parent.linkedMembers.length}
            canWrite={status.canWrite}
          />
        </ModuleCard>
      </div>
    </ModuleShell>
  );
}
