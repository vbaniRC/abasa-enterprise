import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

/**
 * Parent edit-by-id is blocked pending tenancy. Loading any parent by bare id
 * via service role would be global, not club-scoped.
 */
export default function EditParentPage() {
  return (
    <ModuleShell
      eyebrow="Parents"
      title="Edit Parent"
      description="Update parent contact details."
      backHref="/dashboard/parents"
    >
      <ModuleCard title="Temporarily unavailable">
        <p className="text-content-muted">
          Editing parent records by id is paused until parent tenancy is
          designed. Without club scope on `public.parents`, a safe load/update
          path is not available.
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
