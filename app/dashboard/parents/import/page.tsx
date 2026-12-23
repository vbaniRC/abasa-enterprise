import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { ParentImportWizard } from "@/app/dashboard/parents/_components/ParentImportWizard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function ParentImportPage() {
  return (
    <ModuleShell
      eyebrow="Parents & Guardians"
      title="Import parents"
      description="Upload a parent spreadsheet, review matches, dry run, and confirm. Nothing is saved until you confirm."
      backHref="/dashboard/parents"
      backLabel="Back to parents"
    >
      <ModuleCard title="Parents import">
        <ParentImportWizard />
      </ModuleCard>
    </ModuleShell>
  );
}
