import { CapacityStatus } from "@/app/dashboard/schedules/_components/CapacityStatus";
import type { LocationDayCapacitySummary as Summary } from "@/app/dashboard/schedules/_lib/types";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

type LocationDayCapacitySummaryProps = {
  summary: Summary;
};

export function LocationDayCapacitySummary({
  summary,
}: LocationDayCapacitySummaryProps) {
  return (
    <div className="space-y-2 rounded-2xl border border-panel bg-panel-soft p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-heading">
            {summary.location_name}
            {!summary.location_active ? " (inactive)" : ""}
          </p>
          <p className="text-xs text-content-subtle">
            {weekdayLabel(summary.weekday)} · Active capacity summary for this
            Location/day
          </p>
        </div>
      </div>

      <CapacityStatus
        capacity={summary.capacity}
        showPeakInterval
        showActiveOnlyNote
      />
    </div>
  );
}
