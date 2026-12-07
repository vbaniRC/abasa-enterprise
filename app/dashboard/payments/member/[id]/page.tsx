"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

export default function MemberPaymentsPage({ params }) {
  const { id: memberId } = params;

  const [items, setItems] = useState([]);

  useEffect(() => {
    loadPayments();
  }, []);

  const loadPayments = async () => {
    const { data } = await supabase
      .from("payments")
      .select("*")
      .eq("member_id", memberId)
      .order("year", { ascending: false })
      .order("month", { ascending: false });

    setItems(data || []);
  };

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Payment History"
      description="Monthly payment records for this member."
    >
      <ModuleCard>
        {items.map((p) => (
          <div
            key={p.id}
            className="mb-4 rounded-2xl border border-panel bg-panel-inset p-4 last:mb-0"
          >
            <p className="font-semibold text-heading">
              {p.month}/{p.year}
            </p>
            <p className="text-content-muted">
              Amount: {p.amount} {p.currency}
            </p>
            <p className="text-content-muted">Status: {p.status}</p>
            {p.note && <p className="text-content-muted">Note: {p.note}</p>}
          </div>
        ))}

        {items.length === 0 && (
          <p className="text-content-subtle">No payments found.</p>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
