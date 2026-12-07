import type { ReactNode } from "react";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";

type ClubShellProps = {
  eyebrow?: string;
  title: string;
  description: string;
  backHref?: string;
  action?: ReactNode;
  children: ReactNode;
};

export function ClubShell({
  eyebrow = "Club settings",
  title,
  description,
  backHref,
  action,
  children,
}: ClubShellProps) {
  return (
    <ModuleShell
      eyebrow={eyebrow}
      title={title}
      description={description}
      backHref={backHref}
      backLabel="Back to club"
      action={action}
    >
      {children}
    </ModuleShell>
  );
}

export function ClubCard({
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

export function EmptyClubState() {
  return (
    <ClubShell
      title="Club not found"
      description="No club is currently owned by the authenticated user."
    >
      <ClubCard>
        <ModuleAlert>
          Club not found. Create or assign a club before managing settings.
        </ModuleAlert>
      </ClubCard>
    </ClubShell>
  );
}

export function StatusBanner({
  success,
  error,
}: {
  success?: string;
  error?: string;
}) {
  if (!success && !error) {
    return null;
  }

  return (
    <ModuleAlert tone={success ? "success" : "danger"}>
      {success || error}
    </ModuleAlert>
  );
}
