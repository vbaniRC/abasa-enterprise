import Link from "next/link";
import { notFound } from "next/navigation";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { getClubParent } from "@/app/dashboard/parents/_lib/parent-management-actions";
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

export default async function ParentChildrenPage({ params }: PageProps) {
  const loaded = await getClubParent(params.id);

  if (isFailure(loaded)) {
    if (loaded.message === "Parent not found.") {
      notFound();
    }

    return (
      <ModuleShell
        eyebrow="Parents"
        title="Linked members"
        description="Members linked to this parent in the current club."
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
      title="Linked members"
      description={`${parent.firstName} ${parent.lastName}`}
      backHref={`/dashboard/parents/${parent.id}`}
    >
      <ModuleCard title="Members in this club">
        {parent.linkedMembers.length === 0 ? (
          <p className="text-sm text-content-subtle">No linked members.</p>
        ) : (
          <ul className="space-y-3">
            {parent.linkedMembers.map((member) => (
              <li key={member.memberId} className="flex items-center justify-between gap-3">
                <div>
                  <Link
                    href={`/dashboard/members/${member.memberId}`}
                    className={ui.link}
                  >
                    {member.firstName} {member.lastName}
                  </Link>
                  <p className="text-sm text-content-muted">
                    {relationLabel(member.relation)}
                  </p>
                </div>
                <Link
                  href={`/dashboard/members/${member.memberId}/parents`}
                  className={ui.btnSecondary}
                >
                  Parents
                </Link>
              </li>
            ))}
          </ul>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
