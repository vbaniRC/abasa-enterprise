import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

export default function AttendanceUpgradePage() {
  return (
    <ModuleShell
      eyebrow="Attendance"
      title="Attendance"
      description="Secure historical attendance is being prepared."
    >
      <ModuleCard>
        <p className="text-sm text-content-muted">
          Attendance is being upgraded to use dated training sessions and secure
          historical records.
        </p>
        <p className="mt-3 text-sm text-content-subtle">
          The previous attendance prototype has been disabled. Existing schedules,
          groups, members and locations are unchanged.
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
