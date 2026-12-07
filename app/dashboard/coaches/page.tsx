"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function CoachesPage() {
  const [coaches, setCoaches] = useState([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    loadCoaches();
  }, []);

  const loadCoaches = async () => {
    const { data, error } = await supabase
      .from("coaches")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error) setCoaches(data);
  };

  const filtered = coaches.filter((c) => {
    const full = `${c.first_name} ${c.last_name}`.toLowerCase();
    return full.includes(search.toLowerCase());
  });

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Coaches"
      description="Search and manage coaching staff records."
      action={
        <Link href="/coaches/add" className={ui.btnPrimary}>
          Add Coach
        </Link>
      }
    >
      <ModuleCard>
        <input
          type="text"
          placeholder="Search coaches..."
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
                <th className={ui.th}>Hourly Rate</th>
                <th className={ui.th}>Active</th>
                <th className={ui.th}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} className={ui.tr}>
                  <td className={ui.td}>
                    {c.first_name} {c.last_name}
                  </td>
                  <td className={ui.td}>{c.email}</td>
                  <td className={ui.td}>{c.phone}</td>
                  <td className={ui.td}>{c.cijena_po_satu || "—"}</td>
                  <td className={ui.td}>
                    <span
                      className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${
                        c.active
                          ? "border-success/25 bg-success/10 text-success"
                          : "border-panel bg-panel-inset text-content-muted"
                      }`}
                    >
                      {c.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className={ui.td}>
                    <Link href={`/coaches/${c.id}`} className={ui.link}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={6}>
                    No coaches found.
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