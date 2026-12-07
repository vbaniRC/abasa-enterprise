"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function AddGroupPage() {
  const router = useRouter();

  const [programs, setPrograms] = useState([]);

  const [form, setForm] = useState({
    program_id: "",
    name: "",
    level: "",
    age_group: "",
    description: "",
    min_age: "",
    max_age: "",
  });

  useEffect(() => {
    loadPrograms();
  }, []);

  const loadPrograms = async () => {
    const { data } = await supabase.from("programs").select("id, name");
    setPrograms(data || []);
  };

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const payload = {
      ...form,
      min_age: form.min_age ? Number(form.min_age) : null,
      max_age: form.max_age ? Number(form.max_age) : null,
    };

    const { error } = await supabase.from("groups").insert([payload as never]);

    if (!error) router.push("/groups");
  };

  return (
    <ModuleShell
      eyebrow="Groups"
      title="Add Group"
      description="Create a new group under an existing program."
      backHref="/dashboard/groups"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className={ui.label}>Program</label>
            <select
              name="program_id"
              className={ui.input}
              value={form.program_id}
              onChange={handleChange}
              required
            >
              <option value="">Select program...</option>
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
              required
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
            Save Group
          </button>
        </form>
      </ModuleCard>
    </ModuleShell>
  );
}
