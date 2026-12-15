import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

/**
 * Parent directory is blocked pending tenancy.
 * Zero-policy RLS already returns empty client reads; do not restore a global
 * `select * from parents` via service role.
 */
export default function ParentsPage() {
  return (
    <ModuleShell
      eyebrow="Parents"
      title="Parents"
      description="Search and manage parent contact records."
    >
      <ModuleCard title="Directory temporarily unavailable">
        <p className="text-content-muted">
          The club parent directory is temporarily unavailable while parent
          tenancy is decided. `public.parents` has no `club_id`, so a global
          parent list or search cannot be exposed safely under production RLS.
        </p>
        <p className="mt-3 text-sm text-content-subtle">
          Linked parents for an individual member can still be viewed from that
          member&apos;s Parents page when a join-scoped link already exists.
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
