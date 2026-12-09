"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { ProgramListItem } from "@/app/dashboard/programs/_lib/types";

type ProgramsListProps = {
  programs: ProgramListItem[];
};

export function ProgramsList({ programs }: ProgramsListProps) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return programs;
    }

    return programs.filter((program) =>
      program.name.toLowerCase().includes(query)
    );
  }, [programs, search]);

  return (
    <>
      <input
        type="search"
        placeholder="Search programs..."
        className={ui.input}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        aria-label="Search programs"
      />

      <div className={`mt-6 ${ui.tableWrap}`}>
        <table className={ui.table}>
          <thead className={ui.thead}>
            <tr>
              <th className={ui.th}>Name</th>
              <th className={ui.th}>Description</th>
              <th className={ui.th}>Actions</th>
            </tr>
          </thead>

          <tbody>
            {filtered.map((program) => (
              <tr key={program.id} className={ui.tr}>
                <td className={ui.td}>{program.name}</td>
                <td className={`${ui.td} text-content-muted`}>
                  {program.description || "—"}
                </td>
                <td className={ui.td}>
                  <Link
                    href={`/dashboard/programs/${program.id}`}
                    className={ui.link}
                  >
                    Edit
                  </Link>
                </td>
              </tr>
            ))}

            {filtered.length === 0 ? (
              <tr>
                <td
                  className={`${ui.td} text-center text-content-subtle`}
                  colSpan={3}
                >
                  No programs found.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
