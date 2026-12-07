"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

export default function AttendanceToday() {
  const [items, setItems] = useState([]);

  const coachId = "COACH_ID_FROM_AUTH"; // zamijeni kad dodaš auth

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    const today = new Date();
    const weekday = today.getDay() === 0 ? 7 : today.getDay();

    const { data: schedule } = await supabase
      .from("schedule")
      .select("*")
      .eq("coach_id", coachId)
      .eq("weekday", weekday);

    const { data: groups } = await supabase.from("groups").select("id, name");
    const { data: locations } = await supabase.from("locations").select("id, name");

    const items = (schedule || []).map((s) => ({
      ...s,
      groupName: groups?.find((g) => g.id === s.group_id)?.name || "—",
      locationName: locations?.find((l) => l.id === s.location_id)?.name || "—",
    }));

    setItems(items);
  };

  return (
    <ModuleShell
      eyebrow="Attendance"
      title="Today's Attendance"
      description="Open today's sessions to record member attendance."
    >
      <ModuleCard>
        {items.length === 0 && (
          <p className="text-content-subtle">No sessions today.</p>
        )}

        <div className="space-y-4">
          {items.map((s) => (
            <Link
              key={s.id}
              href={`/attendance/${s.id}`}
              className="block rounded-2xl border border-panel bg-panel-inset p-4 text-heading transition hover:border-panel-strong hover:bg-panel-soft"
            >
              <p className="font-semibold">{s.groupName}</p>
              <p className="text-content-muted">{s.locationName}</p>
              <p className="text-content-muted">
                {s.start_time} – {s.end_time}
              </p>
            </Link>
          ))}
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}
