"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function EditPaymentPage({ params }) {
  const { id } = params;
  const router = useRouter();

  const [payment, setPayment] = useState(null);

  useEffect(() => {
    loadPayment();
  }, []);

  const loadPayment = async () => {
    const { data } = await supabase
      .from("payments")
      .select("*")
      .eq("id", id)
      .single();

    setPayment(data);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setPayment((prev) => ({ ...prev, [name]: value }));
  };

  const handleSave = async (e) => {
    e.preventDefault();

    await supabase
      .from("payments")
      .update(payment)
      .eq("id", id);

    router.push("/payments");
  };

  const handleDelete = async () => {
    await supabase.from("payments").delete().eq("id", id);
    router.push("/payments");
  };

  if (!payment) {
    return (
      <ModuleShell
        eyebrow="Payments"
        title="Edit Payment"
        description="Update payment amount, status, and notes."
        backHref="/dashboard/payments"
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Edit Payment"
      description="Update payment amount, status, and notes."
      backHref="/dashboard/payments"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <label className={ui.label}>Amount</label>
            <input
              type="number"
              name="amount"
              step="0.01"
              className={ui.input}
              value={payment.amount}
              onChange={handleChange}
            />
          </div>

          <div>
            <label className={ui.label}>Status</label>
            <select
              name="status"
              className={ui.input}
              value={payment.status}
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
              value={payment.note || ""}
              onChange={handleChange}
            />
          </div>

          <button type="submit" className={ui.btnPrimary}>
            Save Changes
          </button>
        </form>

        <button onClick={handleDelete} className={`mt-6 ${ui.btnDanger}`}>
          Delete Payment
        </button>
      </ModuleCard>
    </ModuleShell>
  );
}