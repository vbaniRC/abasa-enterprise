import type { ReactNode } from "react";
import { UserGroupIcon } from "@heroicons/react/24/outline";

import {
  ModuleCard,
  ModuleEmpty,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import type { MemberStatus } from "@/app/dashboard/members/_lib/types";

export function MembersShell({
  title,
  description,
  backHref,
  action,
  children,
}: {
  title: string;
  description: string;
  backHref?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ModuleShell
      eyebrow="Members"
      title={title}
      description={description}
      backHref={backHref}
      backLabel="Back to members"
      action={action}
      heroOverflowVisible
    >
      {children}
    </ModuleShell>
  );
}

export function MembersCard({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <ModuleCard title={title} description={description}>
      {children}
    </ModuleCard>
  );
}

export function StatusBadge({ status }: { status: MemberStatus }) {
  const classes = {
    active: "border-success/25 bg-success/10 text-success",
    inactive: "border-panel bg-panel-inset text-content-muted",
    pending: "border-warning/25 bg-warning/10 text-warning",
  }[status];

  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${classes}`}
    >
      {status}
    </span>
  );
}

export function EmptyMembersState({
  title = "No members found",
  message,
}: {
  title?: string;
  message: string;
}) {
  return (
    <ModuleEmpty
      title={title}
      message={message}
      icon={<UserGroupIcon className="h-7 w-7" />}
    />
  );
}
