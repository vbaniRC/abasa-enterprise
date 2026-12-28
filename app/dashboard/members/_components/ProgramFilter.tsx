"use client";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import { useMembersDirectoryNavigation } from "@/app/dashboard/members/_components/members-directory-navigation";
import {
  parseMembersGroupFilter,
  serializeMembersGroupFilter,
} from "@/app/dashboard/members/_lib/members-group-filter";
import type {
  MembersFilterOption,
  MembersGroupFilterOption,
} from "@/app/dashboard/members/_lib/types";

type ProgramFilterProps = {
  programs: MembersFilterOption[];
  groups: MembersGroupFilterOption[];
  value: string;
  search: string;
  status: string;
  group: string;
};

export function ProgramFilter({
  programs,
  groups,
  value,
  search,
  status,
  group,
}: ProgramFilterProps) {
  const { navigate } = useMembersDirectoryNavigation();

  return (
    <label className={ui.label}>
      Program
      <select
        className={ui.input}
        value={value}
        aria-label="Filter by program"
        onChange={(event) => {
          const nextProgram = event.target.value;
          const selectedIds = parseMembersGroupFilter(group);
          const nextGroup = serializeMembersGroupFilter(
            nextProgram
              ? selectedIds.filter((id) =>
                  groups.some(
                    (item) => item.id === id && item.programId === nextProgram
                  )
                )
              : selectedIds
          );

          navigate(
            buildMembersHref({
              search,
              status,
              program: nextProgram,
              group: nextGroup,
              page: 1,
            })
          );
        }}
      >
        <option value="">All programs</option>
        {programs.map((program) => (
          <option key={program.id} value={program.id}>
            {program.name}
          </option>
        ))}
      </select>
    </label>
  );
}
