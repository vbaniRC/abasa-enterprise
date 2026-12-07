"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function ParentsPage() {
  const [parents, setParents] = useState([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    loadParents();
  }, []);

  const loadParents = async () => {
    const { data } = await supabase
      .from("parents")
      .select("*")
      .order("created_at", { ascending: false });

    setParents(data || []);
  };

  const filtered = parents.filter((p) => {
    const full = `${p.first_name} ${p.last_name}`.toLowerCase();
    return full.includes(search.toLowerCase());
  });

  return (
    <ModuleShell
      eyebrow="Parents"
      title="Parents"
      description="Search and manage parent contact records."
      action={
        <Link href="/parents/add" className={ui.btnPrimary}>
          Add Parent
        </Link>
      }
    >
      <ModuleCard>
        <input
          type="text"
          placeholder="Search parents..."
          className={ui.input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className={`mt-6 ${ui.tableWrap}`}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>Name</th>
                <th className={ui.th}>Email</th>
                <th className={ui.th}>Phone</th>
                <th className={ui.th}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filtered.map((p) => (
                <tr key={p.id} className={ui.tr}>
                  <td className={ui.td}>
                    {p.first_name} {p.last_name}
                  </td>
                  <td className={ui.td}>{p.email}</td>
                  <td className={ui.td}>{p.phone}</td>
                  <td className={ui.td}>
                    <Link href={`/parents/${p.id}`} className={ui.link}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={4}>
                    No parents found.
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