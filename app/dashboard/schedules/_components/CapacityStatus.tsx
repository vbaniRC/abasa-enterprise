import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from "@heroicons/react/24/outline";

import {
  capacityStatusLabel,
  type CapacityComputationResult,
} from "@/app/dashboard/schedules/_lib/capacity";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";

type CapacityStatusProps = {
  capacity: CapacityComputationResult | null;
  unavailable?: boolean;
  compact?: boolean;
  showPeakInterval?: boolean;
  showActiveOnlyNote?: boolean;
};

function toneClasses(
  status: CapacityComputationResult["status"] | "unavailable"
) {
  switch (status) {
    case "within":
      return "border-success/25 bg-success/10 text-success";
    case "at-limit":
      return "border-warning/25 bg-warning/10 text-warning";
    case "exceeded":
      return "border-danger/25 bg-danger/10 text-danger";
    case "unavailable":
      return "border-warning/25 bg-warning/10 text-warning";
    case "no-limit":
    default:
      return "border-panel bg-panel-inset text-content-muted";
  }
}

function StatusIcon({
  status,
}: {
  status: CapacityComputationResult["status"] | "unavailable";
}) {
  const className = "mt-0.5 h-4 w-4 shrink-0";

  switch (status) {
    case "within":
      return <CheckCircleIcon className={className} aria-hidden="true" />;
    case "at-limit":
      return (
        <ExclamationTriangleIcon className={className} aria-hidden="true" />
      );
    case "exceeded":
      return <ExclamationCircleIcon className={className} aria-hidden="true" />;
    case "unavailable":
      return (
        <ExclamationTriangleIcon className={className} aria-hidden="true" />
      );
    case "no-limit":
    default:
      return <InformationCircleIcon className={className} aria-hidden="true" />;
  }
}

export function CapacityStatus({
  capacity,
  unavailable = false,
  compact = false,
  showPeakInterval = true,
  showActiveOnlyNote = false,
}: CapacityStatusProps) {
  if (unavailable || !capacity) {
    return (
      <div
        className={`flex items-start gap-2 rounded-2xl border px-3 py-2 text-sm ${toneClasses(
          "unavailable"
        )}`}
        role="status"
      >
        <StatusIcon status="unavailable" />
        <div>
          <p className="font-medium">Capacity unavailable</p>
          {!compact ? (
            <p className="mt-1 text-xs opacity-90">
              Schedule list remains available. Capacity estimates use current
              active group assignments, not attendance history.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  const peakInterval =
    showPeakInterval && capacity.peakIntervals[0]
      ? formatScheduleTimeRange(
          capacity.peakIntervals[0].startTime,
          capacity.peakIntervals[0].endTime
        )
      : null;

  return (
    <div
      className={`flex items-start gap-2 rounded-2xl border px-3 py-2 text-sm ${toneClasses(
        capacity.status
      )}`}
      role="status"
    >
      <StatusIcon status={capacity.status} />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{capacityStatusLabel(capacity)}</p>
        {!compact ? (
          <p className="text-xs opacity-90">
            Peak active athletes: {capacity.peakAthletes}
            {capacity.recommendedMax != null
              ? ` · Recommended max: ${capacity.recommendedMax}`
              : ""}
          </p>
        ) : null}
        {peakInterval ? (
          <p className="text-xs opacity-90">Peak interval: {peakInterval}</p>
        ) : null}
        {showActiveOnlyNote ? (
          <p className="text-xs opacity-90">
            Based on active schedules and active athletes only. Capacity
            estimates use current active group assignments, not attendance
            history.
          </p>
        ) : null}
      </div>
    </div>
  );
}
