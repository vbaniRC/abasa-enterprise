"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function ParentChildrenPage({ params }) {
  const { id: parentId } = params;

  const [parent, setParent] = useState<any>(null);
  const [children, setChildren] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);

  useEffect(() => {
    loadParent();
    loadChildren();
  }, []);

  const loadParent = async () => {
    const { data } = await supabase
      .from("parents")
      .select("*")
      .eq("id", parentId)
      .single();
    setParent(data);
  };

  const loadChildren = async () => {
    const { data } = await supabase
      .from("members_parents")
      .select("member_id, members(*)")
      .eq("parent_id", parentId);
    setChildren(data || []);
  };

  const handleSearch = async () => {
    if (search.trim().length < 2) return;
    const { data } = await supabase
      .from("members")
      .select("*")
      .or(
        `first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%`
      );
    setSearchResults(data || []);
  };

  const linkChild = async (memberId: number) => {
    await supabase.from("members_parents").insert([
      {
        member_id: memberId,
        parent_id: Number(parentId),
        relation: "parent",
      },
    ]);
    loadChildren();
    setSearchResults([]);
    setSearch("");
  };

  const unlinkChild = async (memberId: number) => {
    await supabase
      .from("members_parents")
      .delete()
      .eq("member_id", memberId)
      .eq("parent_id", Number(parentId));
    loadChildren();
  };

  if (!parent) {
    return (
      <ModuleShell
        eyebrow="Parents"
        title="Linked children"
        description="Manage member links for this parent."
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Parents"
      title={`Children of ${parent.first_name} ${parent.last_name}`}
      description="View linked members and search to add new child relationships."
    >
      <ModuleCard title="Linked Children" className="max-w-2xl">
        {children.length === 0 && (
          <p className="text-content-subtle">No children linked.</p>
        )}
        {children.map((c) => (
          <div
            key={c.member_id}
            className="flex items-center justify-between border-b border-panel py-2"
          >
            <div>
              <p className="font-medium text-heading">
                {c.members.first_name} {c.members.last_name}
              </p>
              <p className="text-sm text-content-muted">{c.members.email}</p>
            </div>
            <button
              onClick={() => unlinkChild(c.member_id)}
              className={ui.btnDanger}
            >
              Remove
            </button>
          </div>
        ))}
      </ModuleCard>

      <ModuleCard title="Add Child" className="max-w-2xl space-y-4">
        <input
          type="text"
          placeholder="Search by name or email..."
          className={ui.input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <button onClick={handleSearch} className={ui.btnPrimary}>
          Search
        </button>

        {searchResults.length > 0 && (
          <div className="rounded-2xl border border-panel bg-panel-inset p-3 space-y-2">
            {searchResults.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between border-b border-panel py-2"
              >
                <div>
                  <p className="font-medium text-heading">
                    {m.first_name} {m.last_name}
                  </p>
                  <p className="text-sm text-content-muted">{m.email}</p>
                </div>
                <button onClick={() => linkChild(m.id)} className={ui.btnPrimary}>
                  Link
                </button>
              </div>
            ))}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}