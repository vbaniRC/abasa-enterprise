"use client";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import { useMembersDirectoryNavigation } from "@/app/dashboard/members/_components/members-directory-navigation";

type ClearMembersFiltersProps = {
  className?: string;
  label?: string;
};

/** Clears search, status, program, and group query params and resets page. */
export function ClearMembersFilters({
  className,
  label = "Clear filters",
}: ClearMembersFiltersProps) {
  const { navigate } = useMembersDirectoryNavigation();

  return (
    <button
      type="button"
      className={className ?? ui.btnSecondary}
      onClick={() => {
        navigate(buildMembersHref({}));
        document
          .querySelector<HTMLInputElement>('input[aria-label="Search members"]')
          ?.focus();
      }}
    >
      {label}
    </button>
  );
}
