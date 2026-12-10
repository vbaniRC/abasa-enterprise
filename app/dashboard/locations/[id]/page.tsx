import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  getClubLocationById,
  isValidLocationId,
} from "@/app/dashboard/locations/_lib/data";
import type { LocationDetail } from "@/app/dashboard/locations/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type LocationDetailsPageProps = {
  params: {
    id: string;
  };
};

function MetadataRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="text-sm text-heading">{value}</p>
    </div>
  );
}

function formatRecommendedMax(value: number | null) {
  if (value == null) {
    return "No limit set";
  }

  return String(value);
}

export default async function LocationDetailsPage({
  params,
}: LocationDetailsPageProps) {
  if (!isValidLocationId(params.id)) {
    notFound();
  }

  let location: LocationDetail | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubLocationById(params.id);
    location = result?.location ?? null;
  } catch {
    loadError = "Unable to load this location.";
  }

  if (!loadError && !location) {
    notFound();
  }

  return (
    <ModuleShell
      eyebrow="Locations"
      title={location?.name ?? "Location Details"}
      description="Review venue details and recommended athlete guidance."
      backHref="/dashboard/locations"
      backLabel="Back to locations"
      action={
        location ? (
          <Link
            href={`/dashboard/locations/${location.id}/edit`}
            className={ui.btnPrimary}
          >
            Edit location
          </Link>
        ) : null
      }
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError || !location ? (
          <p className="text-sm text-content-muted">
            Location data could not be loaded. Refresh the page or return to the
            locations list.
          </p>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  location.active
                    ? "border-success/25 bg-success/10 text-success"
                    : "border-panel bg-panel-chip text-content-muted"
                }`}
              >
                {location.active ? "Active" : "Inactive"}
              </span>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              {location.address ? (
                <MetadataRow label="Address" value={location.address} />
              ) : null}
              {location.city ? (
                <MetadataRow label="City" value={location.city} />
              ) : null}
              <MetadataRow
                label="Recommended max athletes"
                value={formatRecommendedMax(location.recommended_max_athletes)}
              />
            </div>

            {location.description ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
                  Description
                </p>
                <p className="whitespace-pre-wrap text-sm text-content">
                  {location.description}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
