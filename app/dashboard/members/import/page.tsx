import { headers } from "next/headers";
import { ModuleAlert, ModuleChip } from "@/app/dashboard/_components/ModuleShell";
import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { getClubContext } from "@/app/dashboard/club/_lib/data";
import { getMembers } from "@/app/dashboard/members/_lib/actions";
import { ImportWizard } from "@/app/dashboard/members/import/_components/ImportWizard";
import {
  evaluateGeneralLiveWindow,
  readGeneralLiveWindowEnv,
  readGeneralMemberImportMode,
  resolveMemberImportLiveGate,
} from "@/app/dashboard/members/import/_lib/general-member-import";
import { IMPORT_AUTHORIZATION_EXPIRED_MESSAGE } from "@/app/dashboard/members/import/_lib/import-error-text";
import {
  evaluateProductionLiveAuthorization,
  readProductionLiveAuthorizationEnv,
} from "@/app/dashboard/members/import/_lib/production-live-authorization";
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
  const now = new Date();
  const productionDecision = evaluateProductionLiveAuthorization(
    readProductionLiveAuthorizationEnv(process.env),
    now,
    headers()
  );
  const generalWindow = evaluateGeneralLiveWindow(
    readGeneralLiveWindowEnv(process.env),
    now
  );
  const liveGate = resolveMemberImportLiveGate({
    general: readGeneralMemberImportMode(process.env),
    trustedHostPassed: productionDecision.trustedHostPassed,
    environmentMatched: productionDecision.environmentMatched,
    legacyActive: productionDecision.active,
    generalWindowActive: generalWindow === "active",
  });
  const productionLiveAuthorized = liveGate === "general" || liveGate === "legacy";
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
      description="The club directory stays behind the import wizard. Production writes stay disabled."
      action={
        <ModuleChip>
          <p className="font-semibold text-heading">{directory.count} members</p>
          <p className="mt-1">Dry-run only</p>
        </ModuleChip>
      }
    >
      <ModuleAlert tone="warning">
        Members Import 1.7. Production writes are disabled. Dry-run only.
      </ModuleAlert>
      {generalWindow === "expired" && !productionLiveAuthorized ? (
        <ModuleAlert tone="warning">{IMPORT_AUTHORIZATION_EXPIRED_MESSAGE}</ModuleAlert>
      ) : null}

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
        productionLiveAuthorized={productionLiveAuthorized}
      />
    </MembersShell>
  );
}
