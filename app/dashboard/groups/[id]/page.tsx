"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function EditGroupPage({ params }) {
  const router = useRouter();
  const { id } = params;

  const [programs, setPrograms] = useState([]);
  const [form, setForm] = useState(null);

  useEffect(() => {
    loadPrograms();
    loadGroup();
  }, []);

  const loadPrograms = async () => {
    const { data } = await supabase.from("programs").select("id, name");
    setPrograms(data || []);
  };

  const loadGroup = async () => {
    const { data } = await supabase
      .from("groups")
      .select("*")
      .eq("id", id)
      .single();

    setForm(data);
  };

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSave = async (e) => {
    e.preventDefault();

    const payload = {
      ...form,
      min_age: form.min_age ? Number(form.min_age) : null,
      max_age: form.max_age ? Number(form.max_age) : null,
    };

    await supabase.from("groups").update(payload).eq("id", id);

    router.push("/groups");
  };

  const handleDelete = async () => {
    await supabase.from("groups").delete().eq("id", id);
    router.push("/groups");
  };

  if (!form) {
    return (
      <ModuleShell
        eyebrow="Groups"
        title="Edit Group"
        description="Update group metadata and age bounds."
        backHref="/dashboard/groups"
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Groups"
      title="Edit Group"
      description="Update group metadata and age bounds."
      backHref="/dashboard/groups"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <label className={ui.label}>Program</label>
            <select
              name="program_id"
              className={ui.input}
            value={form.program_id}
            onChange={handleChange}
            required
          >
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={ui.label}>Group Name</label>
          <input
            name="name"
            className={ui.input}
            value={form.name}
            onChange={handleChange}
          />
        </div>

        <div>
          <label className={ui.label}>Level</label>
          <input
            name="level"
            className={ui.input}
            value={form.level}
            onChange={handleChange}
          />
        </div>

        <div>
          <label className={ui.label}>Age Group</label>
          <input
            name="age_group"
            className={ui.input}
            value={form.age_group}
            onChange={handleChange}
          />
        </div>

        <div>
          <label className={ui.label}>Description</label>
          <textarea
            name="description"
            className={ui.input}
            value={form.description}
            onChange={handleChange}
          />
        </div>

        <div className="flex gap-4">
          <div className="flex-1">
            <label className={ui.label}>Min Age</label>
            <input
              name="min_age"
              type="number"
              className={ui.input}
              value={form.min_age}
              onChange={handleChange}
            />
          </div>

          <div className="flex-1">
            <label className={ui.label}>Max Age</label>
            <input
              name="max_age"
              type="number"
              className={ui.input}
              value={form.max_age}
              onChange={handleChange}
            />
          </div>
        </div>

        <button type="submit" className={ui.btnPrimary}>
          Save Changes
        </button>
      </form>

      <button onClick={handleDelete} className={`mt-6 ${ui.btnDanger}`}>
        Delete Group
      </button>
      </ModuleCard>
    </ModuleShell>
  );
}
