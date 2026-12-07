"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function EditMemberPage({ params }) {
  const router = useRouter();
  const { id } = params;

  const [form, setForm] = useState(null);

  useEffect(() => {
    loadMember();
  }, []);

  const loadMember = async () => {
    const { data } = await supabase
      .from("members")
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

    await supabase.from("members").update(form).eq("id", id);

    router.push("/users");
  };

  const handleDelete = async () => {
    await supabase.from("members").delete().eq("id", id);
    router.push("/users");
  };

  if (!form) {
    return (
      <ModuleShell
        eyebrow="Members"
        title="Edit Member"
        description="Update member contact details."
        backHref="/dashboard/users"
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Members"
      title="Edit Member"
      description="Update member contact details."
      backHref="/dashboard/users"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <label className={ui.label}>First Name</label>
            <input
              name="first_name"
              className={ui.input}
              value={form.first_name}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>Last Name</label>
            <input
              name="last_name"
              className={ui.input}
              value={form.last_name}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>Email</label>
            <input
              name="email"
              className={ui.input}
              value={form.email}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>Phone</label>
            <input
              name="phone"
              className={ui.input}
              value={form.phone}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>Date of Birth</label>
            <input
              name="date_of_birth"
              type="date"
              className={ui.input}
              value={form.date_of_birth}
              onChange={handleChange}
            />
          </div>

          <button type="submit" className={ui.btnPrimary}>
            Save Changes
          </button>
        </form>

        <button onClick={handleDelete} className={`mt-6 ${ui.btnDanger}`}>
          Delete Member
        </button>
      </ModuleCard>
    </ModuleShell>
  );
}