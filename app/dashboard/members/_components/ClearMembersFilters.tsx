"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";

type ClearMembersFiltersProps = {
  className?: string;
  label?: string;
};

/** Clears search, status, program, and group query params and resets page. */
export function ClearMembersFilters({
  className,
  label = "Clear filters",
}: ClearMembersFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className={className ?? ui.btnSecondary}
      disabled={isPending}
      onClick={() => {
        startTransition(() => {
          router.push(buildMembersHref({}));
        });
      }}
    >
      {label}
    </button>
  );
}
