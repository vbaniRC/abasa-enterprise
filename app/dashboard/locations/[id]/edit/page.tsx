import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { EditLocationForm } from "@/app/dashboard/locations/_components/EditLocationForm";
import {
  getClubLocationById,
  isValidLocationId,
} from "@/app/dashboard/locations/_lib/data";
import type { LocationDetail } from "@/app/dashboard/locations/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type EditLocationPageProps = {
  params: {
    id: string;
  };
};

export default async function EditLocationPage({
  params,
}: EditLocationPageProps) {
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
      title="Edit Location"
      description="Update venue details or deactivate this location without deleting it."
      backHref={`/dashboard/locations/${params.id}`}
      backLabel="Back to location"
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard className="max-w-xl">
        {loadError || !location ? (
          <p className="text-sm text-content-muted">
            Location data could not be loaded. Refresh the page or return to the
            location details.
          </p>
        ) : (
          <EditLocationForm location={location} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
