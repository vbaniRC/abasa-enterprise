"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function ProgramsPage() {
  const [programs, setPrograms] = useState([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    loadPrograms();
  }, []);

  const loadPrograms = async () => {
    const { data, error } = await supabase
      .from("programs")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error) setPrograms(data);
  };

  const filtered = programs.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <ModuleShell
      eyebrow="Programs"
      title="Programs"
      description="Search and manage training programs."
      action={
        <Link href="/dashboard/programs/add" className={ui.btnPrimary}>
          Add Program
        </Link>
      }
    >
      <ModuleCard>
        <input
          type="text"
          placeholder="Search programs..."
          className={ui.input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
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
              {filtered.map((p) => (
                <tr key={p.id} className={ui.tr}>
                  <td className={ui.td}>{p.name}</td>
                  <td className={`${ui.td} text-content-muted`}>
                    {p.description || "—"}
                  </td>
                  <td className={ui.td}>
                    <Link href={`/dashboard/programs/${p.id}`} className={ui.link}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={3}>
                    No programs found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}
