"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function AddMemberPage() {
  const router = useRouter();

  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    date_of_birth: "",
    active: true,
  });

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const { error } = await supabase.from("members").insert([form as never]);

    if (!error) router.push("/users");
  };

  return (
    <ModuleShell
      eyebrow="Members"
      title="Add Member"
      description="Create a new member profile."
      backHref="/dashboard/users"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className={ui.label}>First Name</label>
            <input
              name="first_name"
              className={ui.input}
              value={form.first_name}
              onChange={handleChange}
              required
            />
          </div>

          <div>
            <label className={ui.label}>Last Name</label>
            <input
              name="last_name"
              className={ui.input}
              value={form.last_name}
              onChange={handleChange}
              required
            />
          </div>

          <div>
            <label className={ui.label}>Email</label>
            <input
              name="email"
              type="email"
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
            Save Member
          </button>
        </form>
      </ModuleCard>
    </ModuleShell>
  );
}