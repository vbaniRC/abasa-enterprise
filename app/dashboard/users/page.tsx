"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function UsersPage() {
  const [members, setMembers] = useState([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    loadMembers();
  }, []);

  const loadMembers = async () => {
    const { data, error } = await supabase
      .from("members")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error) setMembers(data);
  };

  const filtered = members.filter((m) => {
    const full = `${m.first_name} ${m.last_name}`.toLowerCase();
    return full.includes(search.toLowerCase());
  });

  return (
    <ModuleShell
      eyebrow="Users"
      title="Members"
      description="Search and manage member accounts in the directory."
      action={
        <Link href="/users/add" className={ui.btnPrimary}>
          Add Member
        </Link>
      }
    >
      <ModuleCard>
        <input
          type="text"
          placeholder="Search members..."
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
                <th className={ui.th}>Active</th>
                <th className={ui.th}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filtered.map((m) => (
                <tr key={m.id} className={ui.tr}>
                  <td className={ui.td}>
                    {m.first_name} {m.last_name}
                  </td>
                  <td className={ui.td}>{m.email}</td>
                  <td className={ui.td}>{m.phone}</td>
                  <td className={ui.td}>
                    <span
                      className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${
                        m.active
                          ? "border-success/25 bg-success/10 text-success"
                          : "border-panel bg-panel-inset text-content-muted"
                      }`}
                    >
                      {m.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className={ui.td}>
                    <Link href={`/users/${m.id}`} className={ui.link}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={5}>
                    No members found.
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
