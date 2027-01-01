import Link from "next/link";

import {
  ModuleAlert,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";

export function MemberComposeShortcutNotice({
  code,
  memberId,
  displayName,
}: {
  code: "invalid_member" | "not_found" | "missing_email" | "invalid_email" | "load_failed" | "no_club";
  memberId: number | null;
  displayName: string | null;
}) {
  const copy = communicationsMessages("en");
  const message =
    code === "missing_email"
      ? copy.memberShortcutMissingEmail
      : code === "invalid_email"
        ? copy.memberShortcutInvalidEmail
        : code === "no_club"
          ? copy.noClub
          : code === "load_failed"
            ? copy.errorLoad
            : copy.memberShortcutUnavailable;

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={copy.composeTitle}
      description={copy.memberShortcutBlocked}
      backHref="/dashboard/members"
      backLabel={copy.memberShortcutBackToMembers}
    >
      <ModuleAlert tone="warning">{message}</ModuleAlert>
      {displayName ? (
        <p className="text-sm text-content">
          {copy.memberShortcutMember}: {displayName}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Link className={ui.btnSecondary} href="/dashboard/members">
          {copy.memberShortcutBackToMembers}
        </Link>
        {memberId ? (
          <Link
            className={ui.btnSecondary}
            href={`/dashboard/members/${memberId}/edit`}
          >
            {copy.memberShortcutEditMember}
          </Link>
        ) : null}
      </div>
    </ModuleShell>
  );
}
