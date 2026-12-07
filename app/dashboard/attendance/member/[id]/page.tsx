"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";

export default function MemberAttendanceHistory({ params }) {
  const { id: memberId } = params;

  const [records, setRecords] = useState([]);

  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    const { data } = await supabase
      .from("attendance")
      .select("*, schedule(*, groups(name))")
      .eq("member_id", memberId)
      .order("date", { ascending: false });

    setRecords(data || []);
  };

  return (
    <ModuleShell
      eyebrow="Attendance"
      title="Attendance History"
      description="Review past session attendance for this member."
    >
      <ModuleCard>
        {records.map((r) => (
          <div
            key={r.id}
            className="mb-4 rounded-2xl border border-panel bg-panel-inset p-4 last:mb-0"
          >
            <p className="font-semibold text-heading">{r.schedule.groups.name}</p>
            <p className="text-content-muted">{r.date}</p>
            <p className="text-content">Status: {r.status}</p>
          </div>
        ))}

        {records.length === 0 && (
          <p className="text-content-subtle">No attendance records.</p>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
