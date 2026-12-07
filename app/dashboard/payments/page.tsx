"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function PaymentsPage() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    loadPayments();
  }, []);

  const loadPayments = async () => {
    const { data } = await supabase
      .from("payments")
      .select("*, members(first_name, last_name)")
      .order("year", { ascending: false })
      .order("month", { ascending: false });

    setItems(data || []);
  };

  const statusClass = (s) => {
    if (s === "paid") return "border-success/25 bg-success/10 text-success";
    if (s === "overdue") return "border-danger/25 bg-danger/10 text-danger";
    return "border-warning/25 bg-warning/10 text-warning";
  };

  return (
    <ModuleShell
      eyebrow="Payments"
      title="Payments"
      description="Track member dues, status, and monthly billing."
      action={
        <Link href="/payments/add" className={ui.btnPrimary}>
          Add Payment
        </Link>
      }
    >
      <ModuleCard>
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>Member</th>
                <th className={ui.th}>Month</th>
                <th className={ui.th}>Amount</th>
                <th className={ui.th}>Status</th>
                <th className={ui.th}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {items.map((p) => (
                <tr key={p.id} className={ui.tr}>
                  <td className={ui.td}>
                    {p.members.first_name} {p.members.last_name}
                  </td>
                  <td className={ui.td}>
                    {p.month}/{p.year}
                  </td>
                  <td className={ui.td}>{p.amount} {p.currency}</td>
                  <td className={ui.td}>
                    <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${statusClass(p.status)}`}>
                      {p.status}
                    </span>
                  </td>
                  <td className={ui.td}>
                    <Link href={`/payments/${p.id}`} className={ui.link}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}

              {items.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={5}>
                    No payments found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}
