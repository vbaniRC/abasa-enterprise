"use client";

import { useRouter } from "next/navigation";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import type { MembersFilterOption } from "@/app/dashboard/members/_lib/types";

type ProgramFilterProps = {
  programs: MembersFilterOption[];
  value: string;
  search: string;
  status: string;
  group: string;
  selectedGroupProgramId: string;
};

export function ProgramFilter({
  programs,
  value,
  search,
  status,
  group,
  selectedGroupProgramId,
}: ProgramFilterProps) {
  const router = useRouter();

  return (
    <label className={ui.label}>
      Program
      <select
        className={ui.input}
        value={value}
        aria-label="Filter by program"
        onChange={(event) => {
          const nextProgram = event.target.value;
          const nextGroup =
            nextProgram &&
            group &&
            selectedGroupProgramId &&
            selectedGroupProgramId !== nextProgram
              ? ""
              : group;

          router.push(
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
