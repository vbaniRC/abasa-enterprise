import { ModuleAlert, ModuleChip } from "@/app/dashboard/_components/ModuleShell";
import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { getClubContext } from "@/app/dashboard/club/_lib/data";
import { getMembers } from "@/app/dashboard/members/_lib/actions";
import { ImportWizard } from "@/app/dashboard/members/import/_components/ImportWizard";
import { readMemberImportAvailability } from "@/app/dashboard/members/import/_lib/incident-actions";
import { IMPORT_UNAVAILABLE_MESSAGE } from "@/app/dashboard/members/import/_lib/incident-control";
import {
  isTestOnlyApplicationGateEnabled,
  readTestLiveImportServerEnv,
} from "@/app/dashboard/members/import/_lib/test-live-import";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MembersImportPage() {
  // Manager gate consistent with the rest of the members module.
  // Import writes remain disabled (IMPORT_PRODUCTION_WRITES_ENABLED = false).
  await requireClubManager();
  const clubContext = await getClubContext();
  const testLiveWritesEnabled = isTestOnlyApplicationGateEnabled(
    readTestLiveImportServerEnv(process.env)
  );
  const availability = await readMemberImportAvailability();
  const directory = await getMembers({
    page: 1,
    search: "",
    status: "all",
    program: "",
    group: "",
  });

  return (
    <MembersShell
      title="Members"
      description="The club directory stays behind the import wizard."
      action={
        <ModuleChip>
          <p className="font-semibold text-heading">{directory.count} members</p>
          <p className="mt-1">Dry-run, then LIVE Import</p>
        </ModuleChip>
      }
    >
      <ModuleAlert tone="warning">
        {availability === "unavailable"
          ? IMPORT_UNAVAILABLE_MESSAGE
          : "Review a dry-run, then confirm LIVE Import. Nothing is saved until you confirm."}
      </ModuleAlert>

      <MembersCard
        title="Club members"
        description="This directory is only the background for the wizard. The dry-run does not change it."
      >
        <div className="overflow-x-auto rounded-3xl border border-panel">
          <table className="w-full min-w-[640px] text-left">
            <thead className="bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle">
              <tr>
                <th className="px-5 py-4 font-semibold">Name</th>
                <th className="px-5 py-4 font-semibold">Email</th>
                <th className="px-5 py-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-panel">
              {directory.members.map((member) => (
                <tr key={member.id}>
                  <td className="px-5 py-4 text-sm font-medium text-heading">
                    {`${member.first_name} ${member.last_name}`.trim()}
                  </td>
                  <td className="px-5 py-4 text-sm text-content">
                    {member.email ?? "—"}
                  </td>
                  <td className="px-5 py-4 text-sm text-content">{member.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </MembersCard>
      <ImportWizard
        clubName={clubContext.club?.name ?? null}
        testLiveWritesEnabled={testLiveWritesEnabled}
        managerImportEnabled
        managerLiveAvailable={availability !== "unavailable"}
      />
    </MembersShell>
  );
}
