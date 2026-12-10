import {
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";

export default function SchedulesLoading() {
  return (
    <ModuleShell
      eyebrow="Schedules"
      title="Schedules"
      description="Loading weekly training templates…"
    >
      <ModuleCard>
        <div className="space-y-4" aria-hidden="true">
          <div className="h-10 animate-pulse rounded-xl bg-panel-inset" />
          <div className="h-24 animate-pulse rounded-2xl bg-panel-inset" />
          <div className="h-24 animate-pulse rounded-2xl bg-panel-inset" />
          <div className="h-24 animate-pulse rounded-2xl bg-panel-inset" />
        </div>
        <p className="sr-only">Loading schedules</p>
      </ModuleCard>
    </ModuleShell>
  );
}
