import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { ParentCreateForm } from "@/app/dashboard/parents/_components/ParentCreateForm";
import { getParentManagementStatus } from "@/app/dashboard/parents/_lib/parent-management-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function NewParentPage() {
  const status = await getParentManagementStatus();

  return (
    <ModuleShell
      eyebrow="Parents & Guardians"
      title="Add Parent"
      description="Save a parent or guardian contact for this club. This does not create a login."
      backHref="/dashboard/parents"
      backLabel="Back to parents"
    >
      <ModuleCard title="Parent contact">
        <ParentCreateForm
          canWrite={status.canWrite}
          canCreateAndLink={status.canCreate}
        />
      </ModuleCard>
    </ModuleShell>
  );
}
