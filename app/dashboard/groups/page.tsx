import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { getClubGroups } from "@/app/dashboard/groups/_lib/data";
import type { GroupListItem } from "@/app/dashboard/groups/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GroupsPage() {
  let groups: GroupListItem[] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubGroups();
    groups = result.groups;
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load groups for this club.";
  }

  return (
    <ModuleShell
      eyebrow="Groups"
      title="Groups"
      description="Browse training groups and open one to edit details."
      action={
        <Link href="/dashboard/groups/add" className={ui.btnPrimary}>
          Add Group
        </Link>
      }
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so groups cannot be listed.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError ? (
          <p className="text-sm text-content-muted">
            Group data could not be loaded. Refresh the page or try again later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before viewing groups.
          </p>
        ) : (
          <div className="space-y-4">
            {groups.map((group) => (
              <Link
                key={group.id}
                href={`/dashboard/groups/${group.id}`}
                className="block rounded-2xl border border-panel bg-panel-inset p-4 text-heading transition hover:border-panel-strong hover:bg-panel-soft"
              >
                {group.name}
              </Link>
            ))}

            {groups.length === 0 ? (
              <p className="text-content-subtle">No groups found.</p>
            ) : null}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
