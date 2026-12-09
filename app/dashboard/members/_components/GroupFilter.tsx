"use client";

import { useRouter } from "next/navigation";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import type { MembersGroupFilterOption } from "@/app/dashboard/members/_lib/types";

type GroupFilterProps = {
  groups: MembersGroupFilterOption[];
  value: string;
  search: string;
  status: string;
  program: string;
};

export function GroupFilter({
  groups,
  value,
  search,
  status,
  program,
}: GroupFilterProps) {
  const router = useRouter();

  return (
    <label className={ui.label}>
      Group
      <select
        className={ui.input}
        value={value}
        aria-label="Filter by group"
        onChange={(event) => {
          router.push(
            buildMembersHref({
              search,
              status,
              program,
              group: event.target.value,
              page: 1,
            })
          );
        }}
      >
        <option value="">All groups</option>
        {groups.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </select>
    </label>
  );
}
