"use client";

import { useEffect, useState } from "react";
import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

type DashboardUser = {
  created_at: string;
  role?: string;
};

export default function DashboardPage() {
  const [users, setUsers] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const res = await fetch("/api/users/list");
        const data = await res.json();
        setUsers(data);
      } catch (err) {
        console.error("Error loading dashboard:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  if (loading) {
    return (
      <ModuleShell
        eyebrow="Overview"
        title="Dashboard"
        description="Club-wide user and membership statistics."
      >
        <ModuleCard>
          <p className="text-content-muted">Učitavanje...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  const last30 = new Date();
  last30.setDate(last30.getDate() - 30);

  const newUsers =
    users?.users?.filter((u: DashboardUser) => {
      if (!u?.created_at) return false;
      return new Date(u.created_at) >= last30;
    }).length || 0;

  const totalUsers = users?.users?.length || 0;

  const coaches =
    users?.users?.filter((u: any) => u.role === "coach").length || 0;

  const members =
    users?.users?.filter((u: any) => u.role === "member").length || 0;

  const stats = [
    { label: "Ukupno korisnika", value: totalUsers },
    { label: "Novi u zadnjih 30 dana", value: newUsers },
    { label: "Treneri", value: coaches },
    { label: "Članovi", value: members },
  ];

  return (
    <ModuleShell
      eyebrow="Overview"
      title="Dashboard"
      description="Club-wide user and membership statistics."
    >
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <ModuleCard key={s.label}>
            <h3 className="text-lg font-semibold text-heading">{s.label}</h3>
            <p className="mt-2 text-2xl font-bold text-heading">{s.value}</p>
          </ModuleCard>
        ))}
      </section>
    </ModuleShell>
  );
}
