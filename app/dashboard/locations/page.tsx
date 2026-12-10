import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { LocationRow } from "@/app/dashboard/locations/_components/LocationRow";
import { getClubLocations } from "@/app/dashboard/locations/_lib/data";
import type { LocationListItem } from "@/app/dashboard/locations/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LocationsPage() {
  let locations: LocationListItem[] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubLocations();
    locations = result.locations;
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load locations for this club.";
  }

  return (
    <ModuleShell
      eyebrow="Locations"
      title="Locations"
      description="Manage training venues for your club. Multiple groups may share a location."
      action={
        <Link href="/dashboard/locations/add" className={ui.btnPrimary}>
          Add Location
        </Link>
      }
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so locations cannot be
          listed.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError ? (
          <p className="text-sm text-content-muted">
            Location data could not be loaded. Refresh the page or try again
            later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before viewing locations.
          </p>
        ) : (
          <div className="space-y-4">
            {locations.map((location) => (
              <LocationRow key={location.id} location={location} />
            ))}

            {locations.length === 0 ? (
              <p className="text-content-subtle">No locations found.</p>
            ) : null}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
