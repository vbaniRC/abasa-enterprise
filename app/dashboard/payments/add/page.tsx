"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function AddPaymentPage() {
  const router = useRouter();

  const [members, setMembers] = useState([]);
  const [form, setForm] = useState({
    member_id: "",
    amount: "",
    currency: "EUR",
    month: "",
    year: new Date().getFullYear(),
    status: "unpaid",
    note: "",
  });

  useEffect(() => {
    loadMembers();
  }, []);

  const loadMembers = async () => {
    const { data } = await supabase
      .from("members")
      .select("id, first_name, last_name")
      .order("first_name");

    setMembers(data || []);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    await supabase.from("payments").insert([
      {
        ...form,
        member_id: Number(form.member_id),
        amount: Number(form.amount),
        month: Number(form.month),
      },
    ]);

    router.push("/payments");
  };

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Add Payment"
      description="Record a payment for a member."
      backHref="/dashboard/payments"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className={ui.label}>Member</label>
          <select
            name="member_id"
            className={ui.input}
            value={form.member_id}
            onChange={handleChange}
            required
          >
            <option value="">Select member...</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.first_name} {m.last_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-4">
          <div className="flex-1">
            <label className={ui.label}>Month</label>
            <input
              type="number"
              name="month"
              min="1"
              max="12"
              className={ui.input}
              value={form.month}
              onChange={handleChange}
              required
            />
          </div>

          <div className="flex-1">
            <label className={ui.label}>Year</label>
            <input
              type="number"
              name="year"
              className={ui.input}
              value={form.year}
              onChange={handleChange}
              required
            />
          </div>
        </div>

        <div>
          <label className={ui.label}>Amount</label>
          <input
            type="number"
            name="amount"
            step="0.01"
            className={ui.input}
            value={form.amount}
            onChange={handleChange}
            required
          />
        </div>

        <div>
          <label className={ui.label}>Status</label>
          <select
            name="status"
            className={ui.input}
            value={form.status}
            onChange={handleChange}
          >
            <option value="unpaid">Unpaid</option>
            <option value="paid">Paid</option>
            <option value="overdue">Overdue</option>
          </select>
        </div>

        <div>
          <label className={ui.label}>Note</label>
          <textarea
            name="note"
            className={ui.input}
            value={form.note}
            onChange={handleChange}
          />
        </div>

        <button type="submit" className={ui.btnPrimary}>
          Save Payment
        </button>
      </form>
      </ModuleCard>
    </ModuleShell>
  );
}
