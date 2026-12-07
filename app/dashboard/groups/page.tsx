"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function GroupsPage() {
  const [groups, setGroups] = useState([]);

  useEffect(() => {
    loadGroups();
  }, []);

  const loadGroups = async () => {
    const { data } = await supabase
      .from("groups")
      .select("id, name")
      .order("name", { ascending: true });

    setGroups(data || []);
  };

  return (
    <ModuleShell
      eyebrow="Groups"
      title="Groups"
      description="Browse training groups and open one to edit details."
      action={
        <Link href="/dashboard/groups/add" className={ui.btnPrimary}>
          Add Group
        </Link>
      }
    >
      <ModuleCard>
        <div className="space-y-4">
          {groups.map((g) => (
            <Link
              key={g.id}
              href={`/dashboard/groups/${g.id}`}
              className="block rounded-2xl border border-panel bg-panel-inset p-4 text-heading transition hover:border-panel-strong hover:bg-panel-soft"
            >
              {g.name}
            </Link>
          ))}

          {groups.length === 0 && (
            <p className="text-content-subtle">No groups found.</p>
          )}
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}