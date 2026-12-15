import { ArrowUpTrayIcon } from "@heroicons/react/24/outline";

import { ModuleAlert } from "@/app/dashboard/_components/ModuleShell";
import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { ImportWizard } from "@/app/dashboard/members/import/_components/ImportWizard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MembersImportPage() {
  // Manager gate consistent with the rest of the members module.
  // Import writes remain disabled (IMPORT_PRODUCTION_WRITES_ENABLED = false).
  await requireClubManager();

  return (
    <MembersShell
      title="Import members"
      description="Upload a club roster, map columns, preview validation, and dry-run the import. Production writes stay disabled for Import 1.0."
      backHref="/dashboard/members"
      action={
        <div className="rounded-2xl border border-panel bg-panel-chip p-4 text-accent-strong">
          <ArrowUpTrayIcon className="h-7 w-7" aria-hidden="true" />
        </div>
      }
    >
      <ModuleAlert tone="warning">
        Production writes are disabled for Import 1.0 development. Dry-run only.
      </ModuleAlert>

      <MembersCard
        title="Import wizard"
        description="Follow each step. Nothing is written to the members table until production writes are explicitly enabled in a later milestone."
      >
        <ImportWizard />
      </MembersCard>
    </MembersShell>
  );
}
