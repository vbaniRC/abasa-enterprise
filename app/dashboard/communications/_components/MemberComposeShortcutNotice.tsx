"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import {
  ModuleAlert,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  communicationsMessages,
  resolveCommunicationsLocale,
  type CommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";

const LOCALE_KEY = "abasa-communications-locale";

function subscribeLocale(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function readLocale(): CommunicationsLocale {
  return resolveCommunicationsLocale(window.localStorage.getItem(LOCALE_KEY));
}

function serverLocale(): CommunicationsLocale {
  return "en";
}

export function MemberComposeShortcutNotice({
  code,
  memberId,
  displayName,
}: {
  code: "invalid_member" | "not_found" | "missing_email" | "invalid_email" | "load_failed" | "no_club";
  memberId: number | null;
  displayName: string | null;
}) {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, serverLocale);
  const copy = communicationsMessages(locale);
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
