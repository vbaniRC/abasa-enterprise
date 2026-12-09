import Link from "next/link";

import { GroupActionsMenu } from "@/app/dashboard/groups/_components/GroupActionsMenu";
import type { GroupListItem } from "@/app/dashboard/groups/_lib/types";

type GroupRowProps = {
  group: GroupListItem;
};

export function GroupRow({ group }: GroupRowProps) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-panel-strong hover:bg-panel-soft">
      <Link
        href={`/dashboard/groups/${group.id}`}
        className="min-w-0 flex-1 rounded-xl text-heading transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        aria-label={`Open details for ${group.name}`}
      >
        <span className="block truncate font-medium">{group.name}</span>
      </Link>

      <GroupActionsMenu groupId={group.id} groupName={group.name} />
    </div>
  );
}
