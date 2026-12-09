"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function AddProgramPage() {
  const router = useRouter();

  const [form, setForm] = useState({
    name: "",
    description: "",
  });

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const { error } = await supabase.from("programs").insert([form as never]);

    if (!error) router.push("/dashboard/programs");
  };

  return (
    <ModuleShell
      eyebrow="Programs"
      title="Add Program"
      description="Create a new training program."
      backHref="/dashboard/programs"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className={ui.label}>Program Name</label>
            <input
              name="name"
              className={ui.input}
              value={form.name}
              onChange={handleChange}
              required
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

          <button type="submit" className={ui.btnPrimary}>
            Save Program
          </button>
        </form>
      </ModuleCard>
    </ModuleShell>
  );
}
