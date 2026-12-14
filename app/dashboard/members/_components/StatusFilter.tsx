"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { MemberStatus } from "@/app/dashboard/members/_lib/types";

/** Supported directory status filters. Pending was removed because the members
 * schema only has an `active` boolean — there is no real pending status. */
export const MEMBER_STATUS_FILTERS: Array<{
  label: string;
  value: Exclude<MemberStatus, "pending"> | "all";
}> = [
  { label: "All", value: "all" },
  { label: "Active", value: "active" },
  { label: "Inactive", value: "inactive" },
];

export type MembersStatusFilterValue = (typeof MEMBER_STATUS_FILTERS)[number]["value"];

export function StatusFilter({
  value = "all",
}: {
  value?: MemberStatus | "all";
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function applyStatus(nextStatus: MembersStatusFilterValue) {
    const params = new URLSearchParams(searchParams.toString());

    if (nextStatus === "all") {
      params.delete("status");
    } else {
      params.set("status", nextStatus);
    }

    params.set("page", "1");
    startTransition(() => router.push(`${pathname}?${params.toString()}`));
  }

  const selectedValue: MembersStatusFilterValue =
    value === "active" || value === "inactive" ? value : "all";

  return (
    <div
      className="flex flex-wrap gap-2"
      role="group"
      aria-label="Filter by status"
    >
      {MEMBER_STATUS_FILTERS.map((status) => {
        const selected = status.value === selectedValue;

        return (
          <button
            key={status.value}
            type="button"
            disabled={isPending}
            aria-pressed={selected}
            onClick={() => applyStatus(status.value)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition disabled:opacity-60 ${
              selected
                ? "ui-btn-primary border-transparent"
                : "border-panel text-content-muted hover:border-panel-strong hover:text-heading"
            }`}
          >
            {status.label}
          </button>
        );
      })}
    </div>
  );
}
