import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

function SkeletonBlock({ className }: { className: string }) {
  return (
    <div className={`animate-pulse rounded-2xl bg-panel-chip ${className}`} />
  );
}

export default function ParentsLoading() {
  return (
    <ModuleShell
      eyebrow="Parents & Guardians"
      title="Parents & Guardians"
      description="Loading parent and guardian contacts for this club."
    >
      <ModuleCard>
        <div className="space-y-4">
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-10 w-72" />
        </div>
      </ModuleCard>
      <ModuleCard>
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <SkeletonBlock key={index} className="h-16 w-full" />
          ))}
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}
