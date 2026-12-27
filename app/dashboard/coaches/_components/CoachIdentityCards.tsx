import type { ReactNode } from "react";
import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  coachAccessStatusLabel,
  linkedLoginDisplayName,
  loginLinkLabel,
  loginProfileRoleLabel,
  memberLinkLabel,
} from "@/app/dashboard/coaches/_lib/coach-identity";

export function CoachMemberIdentityCard({
  linked,
  memberId,
  memberName,
  children,
}: {
  linked: boolean;
  memberId: number | null;
  memberName: string | null;
  children?: ReactNode;
}) {
  return (
    <ModuleCard
      title="Member Identity"
      description="Member and coach records stay separate. Links are never inferred from a name or email."
    >
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Link status
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {memberLinkLabel(linked)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Linked Member
          </dt>
          <dd className="mt-1 break-words font-semibold text-heading">
            {linked
              ? memberName?.trim() || "Linked member record is unavailable"
              : "No Member linked"}
          </dd>
        </div>
      </dl>
      {linked && memberId ? (
        <p className="mt-4">
          <Link
            href={`/dashboard/members/${memberId}`}
            className={`${ui.link} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50`}
          >
            Open member profile
          </Link>
        </p>
      ) : (
        <p className="mt-4 text-sm text-content-muted">
          Link a member from the Members directory. This profile does not create
          or link members automatically.
        </p>
      )}
      {children ? <div className="mt-5">{children}</div> : null}
    </ModuleCard>
  );
}

export function CoachLoginIdentityCard({
  linked,
  loginName,
  loginRole,
  loginIsOwner,
  coachAccess,
  children,
}: {
  linked: boolean;
  loginName: string | null;
  loginRole: string | null;
  loginIsOwner: boolean;
  coachAccess: boolean;
  children?: ReactNode;
}) {
  return (
    <ModuleCard
      title="Login Identity"
      description="Login access is independent of the coach contact and the member record."
    >
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Link status
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {loginLinkLabel(linked)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Linked login profile
          </dt>
          <dd className="mt-1 break-words font-semibold text-heading">
            {linked ? linkedLoginDisplayName(loginName) : "No login linked"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Login role
          </dt>
          <dd className="mt-1 break-words font-semibold text-heading">
            {linked
              ? loginProfileRoleLabel({
                  role: loginRole,
                  is_owner: loginIsOwner,
                })
              : "No login linked"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Coach access
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {coachAccessStatusLabel(coachAccess)}
          </dd>
        </div>
      </dl>
      {children ? <div className="mt-5">{children}</div> : null}
    </ModuleCard>
  );
}
