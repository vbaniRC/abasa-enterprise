"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function EditCoachPage({ params }) {
  const router = useRouter();
  const { id } = params;

  const [form, setForm] = useState(null);

  useEffect(() => {
    loadCoach();
  }, []);

  const loadCoach = async () => {
    const { data } = await supabase
      .from("coaches")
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
      cijena_po_satu: form.cijena_po_satu
        ? Number(form.cijena_po_satu)
        : null,
    };

    await supabase.from("coaches").update(payload).eq("id", id);

    router.push("/coaches");
  };

  const handleDelete = async () => {
    await supabase.from("coaches").delete().eq("id", id);
    router.push("/coaches");
  };

  if (!form) {
    return (
      <ModuleShell
        eyebrow="Coaches"
        title="Edit Coach"
        description="Update coach profile and billing details."
        backHref="/dashboard/coaches"
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Edit Coach"
      description="Update coach profile and billing details."
      backHref="/dashboard/coaches"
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
            <label className={ui.label}>OIB</label>
            <input
              name="oib"
              className={ui.input}
              value={form.oib}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>IBAN</label>
            <input
              name="iban"
              className={ui.input}
              value={form.iban}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>Hourly Rate</label>
            <input
              name="cijena_po_satu"
              type="number"
              step="0.01"
              className={ui.input}
              value={form.cijena_po_satu}
              onChange={handleChange}
            />
          </div>

          <button type="submit" className={ui.btnPrimary}>
            Save Changes
          </button>
        </form>

        <button onClick={handleDelete} className={`mt-6 ${ui.btnDanger}`}>
          Delete Coach
        </button>
      </ModuleCard>
    </ModuleShell>
  );
}