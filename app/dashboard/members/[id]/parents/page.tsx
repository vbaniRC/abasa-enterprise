"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useState } from "react";
import { ui } from "@/app/dashboard/_components/ModuleShell";
import { supabase } from "@/lib/supabaseClient";

export default function MemberParentsPage({ params }) {
  const { id: memberId } = params;
  const parsedMemberId = Number(memberId);

  const [member, setMember] = useState(null);
  const [parents, setParents] = useState([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState([]);

  const loadMember = useCallback(async () => {
    const { data } = await supabase
      .from("members")
      .select("*")
      .eq("id", parsedMemberId)
      .single();

    setMember(data);
  }, [parsedMemberId]);

  const loadParents = useCallback(async () => {
    const { data } = await supabase
      .from("members_parents")
      .select("parent_id, relation, parents(*)")
      .eq("member_id", parsedMemberId);

    setParents(data || []);
  }, [parsedMemberId]);

  useEffect(() => {
    loadMember();
    loadParents();
  }, [loadMember, loadParents]);

  const handleSearch = async () => {
    if (search.trim().length < 2) return;

    const { data } = await supabase
      .from("parents")
      .select("*")
      .or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`);

    setSearchResults(data || []);
  };

  const linkParent = async (parentId) => {
    await supabase.from("members_parents").insert([
      {
        member_id: parsedMemberId,
        parent_id: parentId,
        relation: "parent",
      },
    ]);

    loadParents();
    setSearchResults([]);
    setSearch("");
  };

  const unlinkParent = async (parentId) => {
    await supabase
      .from("members_parents")
      .delete()
      .eq("member_id", parsedMemberId)
      .eq("parent_id", parentId);

    loadParents();
  };

  const createAndLinkParent = async () => {
    const [first, last] = search.split(" ");

    const { data: parent } = await supabase
      .from("parents")
      .insert([
        {
          first_name: first || "",
          last_name: last || "",
          email: "",
          phone: "",
        },
      ])
      .select()
      .single();

    await linkParent(parent.id);
  };

  if (!member) return <p className="text-content-muted">Loading...</p>;

  return (
    <div className="mx-auto max-w-2xl space-y-8 text-content">
      <h1 className="text-3xl font-bold text-heading">
        Parents of {member.first_name} {member.last_name}
      </h1>

      {/* CURRENT PARENTS */}
      <div className="rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="mb-4 text-xl font-semibold text-heading">Linked Parents</h2>

        {parents.length === 0 && (
          <p className="text-content-subtle">No parents linked.</p>
        )}

        {parents.map((p) => (
          <div
            key={p.parent_id}
            className="flex items-center justify-between border-b border-panel py-2"
          >
            <div>
              <p className="font-medium text-heading">
                {p.parents.first_name} {p.parents.last_name}
              </p>
              <p className="text-sm text-content-muted">{p.parents.email}</p>
              <p className="text-sm text-content-muted">{p.parents.phone}</p>
            </div>

            <button
              type="button"
              onClick={() => unlinkParent(p.parent_id)}
              className="rounded-full border border-danger/25 px-3 py-1 text-sm font-semibold text-danger transition hover:bg-danger/10"
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      {/* SEARCH + ADD */}
      <div className="space-y-4 rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="text-xl font-semibold text-heading">Add Parent</h2>

        <input
          type="text"
          placeholder="Search by name, email or phone..."
          className={ui.input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <button type="button" onClick={handleSearch} className={ui.btnPrimary}>
          Search
        </button>

        {searchResults.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-panel bg-panel-inset p-3">
            {searchResults.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between border-b border-panel py-2"
              >
                <div>
                  <p className="font-medium text-heading">
                    {p.first_name} {p.last_name}
                  </p>
                  <p className="text-sm text-content-muted">{p.email}</p>
                  <p className="text-sm text-content-muted">{p.phone}</p>
                </div>

                <button
                  type="button"
                  onClick={() => linkParent(p.id)}
                  className="rounded-full border border-success/25 bg-success/10 px-3 py-1 text-sm font-semibold text-success transition hover:bg-success/15"
                >
                  Link
                </button>
              </div>
            ))}
          </div>
        )}

        {searchResults.length === 0 && search.length >= 2 && (
          <button
            type="button"
            onClick={createAndLinkParent}
            className={ui.btnSecondary}
          >
            Create New Parent & Link
          </button>
        )}
      </div>
    </div>
  );
}
