"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function SchedulePage() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    const { data: schedule } = await supabase
      .from("schedule")
      .select("*")
      .order("weekday", { ascending: true })
      .order("start_time", { ascending: true });

    const { data: groups } = await supabase
      .from("groups")
      .select("id, name");

    const { data: coaches } = await supabase
      .from("coaches")
      .select("id, first_name, last_name");

    const { data: locations } = await supabase
      .from("locations")
      .select("id, name");

    const { data: acceptance } = await supabase
      .from("schedule_acceptance")
      .select("schedule_id, status");

    const items = (schedule || []).map((s) => {
      const group = groups?.find((g) => g.id === s.group_id);
      const coach = coaches?.find((c) => c.id === s.coach_id);
      const location = locations?.find((l) => l.id === s.location_id);
      const acc = acceptance?.find((a) => a.schedule_id === s.id);

      return {
        ...s,
        groupName: group?.name || "—",
        coachName: coach ? `${coach.first_name} ${coach.last_name}` : "—",
        locationName: location?.name || "—",
        status: acc?.status || "pending",
      };
    });

    setItems(items);
  };

  const statusClass = (status: string) => {
    if (status === "accepted") return "border-success/25 bg-success/10 text-success";
    if (status === "rejected") return "border-danger/25 bg-danger/10 text-danger";
    return "border-warning/25 bg-warning/10 text-warning";
  };

  return (
    <ModuleShell
      eyebrow="Schedule"
      title="Schedule"
      description="View weekly sessions, coach assignments, and acceptance status."
      action={
        <Link href="/schedule/add" className={ui.btnPrimary}>
          Add Schedule
        </Link>
      }
    >
      <ModuleCard>
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>Location</th>
                <th className={ui.th}>Coach</th>
                <th className={ui.th}>Group</th>
                <th className={ui.th}>Day</th>
                <th className={ui.th}>Time</th>
                <th className={ui.th}>Status</th>
                <th className={ui.th}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {items.map((s) => (
                <tr key={s.id} className={ui.tr}>
                  <td className={ui.td}>{s.locationName}</td>
                  <td className={ui.td}>{s.coachName}</td>
                  <td className={ui.td}>{s.groupName}</td>
                  <td className={ui.td}>
                    {WEEKDAYS[s.weekday - 1] || s.weekday}
                  </td>
                  <td className={ui.td}>
                    {s.start_time} – {s.end_time}
                  </td>
                  <td className={ui.td}>
                    <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${statusClass(s.status)}`}>
                      {s.status.charAt(0).toUpperCase() + s.status.slice(1)}
                    </span>
                  </td>
                  <td className={ui.td}>
                    <Link href={`/schedule/${s.id}`} className={ui.link}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}

              {items.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={7}>
                    No schedule entries found.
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
