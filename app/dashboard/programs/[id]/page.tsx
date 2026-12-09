"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function EditProgramPage({ params }) {
  const router = useRouter();
  const { id } = params;

  const [form, setForm] = useState(null);

  useEffect(() => {
    loadProgram();
  }, []);

  const loadProgram = async () => {
    const { data } = await supabase
      .from("programs")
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

    await supabase.from("programs").update(form).eq("id", id);

    router.push("/dashboard/programs");
  };

  const handleDelete = async () => {
    await supabase.from("programs").delete().eq("id", id);
    router.push("/dashboard/programs");
  };

  if (!form) {
    return (
      <ModuleShell
        eyebrow="Programs"
        title="Edit Program"
        description="Update program name and description."
        backHref="/dashboard/programs"
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Programs"
      title="Edit Program"
      description="Update program name and description."
      backHref="/dashboard/programs"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <label className={ui.label}>Program Name</label>
            <input
              name="name"
              className={ui.input}
              value={form.name}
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

          <button type="submit" className={ui.btnPrimary}>
            Save Changes
          </button>
        </form>

        <button onClick={handleDelete} className={`mt-6 ${ui.btnDanger}`}>
          Delete Program
        </button>
      </ModuleCard>
    </ModuleShell>
  );
}
