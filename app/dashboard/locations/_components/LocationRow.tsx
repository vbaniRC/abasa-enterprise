import Link from "next/link";

import { LocationActionsMenu } from "@/app/dashboard/locations/_components/LocationActionsMenu";
import type { LocationListItem } from "@/app/dashboard/locations/_lib/types";

type LocationRowProps = {
  location: LocationListItem;
};

function formatRecommendedMax(value: number | null) {
  if (value == null) {
    return "No limit set";
  }

  return String(value);
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        active
          ? "border-success/25 bg-success/10 text-success"
          : "border-panel bg-panel-chip text-content-muted"
      }`}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export function LocationRow({ location }: LocationRowProps) {
  const place = [location.address, location.city].filter(Boolean).join(", ");

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-panel-strong hover:bg-panel-soft">
      <Link
        href={`/dashboard/locations/${location.id}`}
        className="min-w-0 flex-1 rounded-xl text-heading transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        aria-label={`Open details for ${location.name}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{location.name}</span>
          <StatusBadge active={location.active} />
        </div>

        {place ? (
          <p className="mt-1 truncate text-sm text-content-muted">{place}</p>
        ) : null}

        <p className="mt-2 text-xs text-content-subtle">
          Recommended max athletes: {formatRecommendedMax(location.recommended_max_athletes)}
        </p>
      </Link>

      <LocationActionsMenu
        locationId={location.id}
        locationName={location.name}
      />
    </div>
  );
}
