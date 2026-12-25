import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { GroupMemberRow } from "@/app/dashboard/groups/_components/GroupMemberRow";
import { GroupFeePanel } from "@/app/dashboard/payments/_components/GroupFeePanel";
import {
  getClubGroupDetails,
  isValidGroupId,
} from "@/app/dashboard/groups/_lib/data";
import type { GroupDetails } from "@/app/dashboard/groups/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type GroupDetailsPageProps = {
  params: {
    id: string;
  };
};

function formatAgeRange(
  minAge: number | null,
  maxAge: number | null
): string | null {
  if (minAge != null && maxAge != null) {
    return `${minAge}–${maxAge}`;
  }

  if (minAge != null) {
    return `${minAge}+`;
  }

  if (maxAge != null) {
    return `Up to ${maxAge}`;
  }

  return null;
}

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

export default async function GroupDetailsPage({
  params,
}: GroupDetailsPageProps) {
  if (!isValidGroupId(params.id)) {
    notFound();
  }

  let group: GroupDetails | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubGroupDetails(params.id);
    group = result?.group ?? null;
  } catch {
    loadError = "Unable to load this group.";
  }

  if (!loadError && !group) {
    notFound();
  }

  const ageRange = group
    ? formatAgeRange(group.min_age, group.max_age)
    : null;

  return (
    <ModuleShell
      eyebrow="Groups"
      title={group?.name ?? "Group Details"}
      description="Review group details and the members assigned to this group."
      backHref="/dashboard/groups"
      backLabel="Back to groups"
      action={
        group ? (
          <Link
            href={`/dashboard/groups/${group.id}/edit`}
            className={ui.btnPrimary}
          >
            Edit group
          </Link>
        ) : null
      }
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      {loadError || !group ? (
        <ModuleCard>
          <p className="text-sm text-content-muted">
            Group data could not be loaded. Refresh the page or return to the
            groups list.
          </p>
        </ModuleCard>
      ) : (
        <>
          <ModuleCard title="Group">
            <div className="grid gap-5 sm:grid-cols-2">
              <MetadataRow
                label="Program"
                value={group.program_name ?? "Unavailable"}
              />
              {group.level ? (
                <MetadataRow label="Level" value={group.level} />
              ) : null}
              {group.age_group ? (
                <MetadataRow label="Age group" value={group.age_group} />
              ) : null}
              {ageRange ? (
                <MetadataRow label="Age range" value={ageRange} />
              ) : null}
              {group.description ? (
                <div className="space-y-1 sm:col-span-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
                    Description
                  </p>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-heading">
                    {group.description}
                  </p>
                </div>
              ) : null}
            </div>
          </ModuleCard>

          <GroupFeePanel groupId={group.id} />

          <ModuleCard
            title={`Members (${group.members.length})`}
            description="Manage group assignments from Edit Member → Programs & Groups."
          >
            {group.members.length === 0 ? (
              <p className="text-sm text-content-muted">
                No members assigned to this group.
              </p>
            ) : (
              <div className="space-y-3">
                {group.members.map((member) => (
                  <GroupMemberRow key={member.id} member={member} />
                ))}
              </div>
            )}
          </ModuleCard>
        </>
      )}
    </ModuleShell>
  );
}
