import {
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { AddLocationForm } from "@/app/dashboard/locations/_components/AddLocationForm";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function AddLocationPage() {
  return (
    <ModuleShell
      eyebrow="Locations"
      title="Add Location"
      description="Create a training venue for your club."
      backHref="/dashboard/locations"
      backLabel="Back to locations"
    >
      <ModuleCard className="max-w-xl">
        <AddLocationForm />
      </ModuleCard>
    </ModuleShell>
  );
}
