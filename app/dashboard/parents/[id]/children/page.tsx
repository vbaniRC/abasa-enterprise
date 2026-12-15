import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

/**
 * Parent→children management from a bare parent id needs tenancy or a verified
 * club join path. Global parent/member search from this page is unsafe.
 */
export default function ParentChildrenPage() {
  return (
    <ModuleShell
      eyebrow="Parents"
      title="Linked children"
      description="Manage member links for this parent."
      backHref="/dashboard/parents"
    >
      <ModuleCard title="Temporarily unavailable">
        <p className="text-content-muted">
          Managing children from a parent detail page is paused pending parent
          tenancy. Prefer the member&apos;s Parents page for join-scoped link
          review and unlink.
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
