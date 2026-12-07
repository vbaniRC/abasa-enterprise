"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

export default function AttendancePage({ params }) {
  const { schedule_id } = params;

  const [members, setMembers] = useState([]);
  const [schedule, setSchedule] = useState(null);

  const coachId = "COACH_ID_FROM_AUTH"; // zamijeni kad dodaš auth

  useEffect(() => {
    loadSchedule();
  }, []);

  useEffect(() => {
    if (schedule) loadMembers();
  }, [schedule]);

  const loadSchedule = async () => {
    const { data } = await supabase
      .from("schedule")
      .select("*")
      .eq("id", schedule_id)
      .single();
    setSchedule(data);
  };

  const loadMembers = async () => {
    const { data: mg } = await supabase
      .from("members_groups")
      .select("member_id, members(*)")
      .eq("group_id", schedule.group_id);

    const today = new Date().toISOString().slice(0, 10);

    const { data: attendance } = await supabase
      .from("attendance")
      .select("*")
      .eq("schedule_id", schedule_id)
      .eq("date", today);

    const list = (mg || []).map((m) => {
      const att = attendance?.find((a) => a.member_id === m.member_id);
      return {
        ...m.members,
        status: att?.status || "none",
      };
    });

    setMembers(list);
  };

  const setStatus = async (memberId, status) => {
    const date = new Date().toISOString().slice(0, 10);

    const { data: existing } = await supabase
      .from("attendance")
      .select("*")
      .eq("schedule_id", schedule_id)
      .eq("member_id", memberId)
      .eq("date", date)
      .maybeSingle();

    if (existing) {
      await supabase
        .from("attendance")
        .update({ status })
        .eq("id", existing.id);
    } else {
      await supabase.from("attendance").insert([
        {
          schedule_id,
          member_id: memberId,
          coach_id: coachId,
          date,
          status,
        },
      ]);
    }

    loadMembers();
  };

  const statusBtn = (active: boolean, tone: "success" | "danger" | "warning") => {
    if (active) {
      const map = {
        success: "border-success/25 bg-success/10 text-success",
        danger: "border-danger/25 bg-danger/10 text-danger",
        warning: "border-warning/25 bg-warning/10 text-warning",
      };
      return `rounded-full border px-3 py-1 text-xs font-semibold ${map[tone]}`;
    }
    return ui.btnSecondary;
  };

  if (!schedule) {
    return (
      <ModuleShell
        eyebrow="Attendance"
        title="Attendance"
        description="Mark present, absent, or justified for each member."
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Attendance"
      title="Attendance"
      description="Mark present, absent, or justified for each member."
    >
      <ModuleCard>
        {members.map((m) => (
          <div
            key={m.id}
            className="flex flex-col gap-3 border-b border-panel py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="font-medium text-heading">
                {m.first_name} {m.last_name}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setStatus(m.id, "present")}
                className={statusBtn(m.status === "present", "success")}
              >
                Present
              </button>

              <button
                onClick={() => setStatus(m.id, "absent")}
                className={statusBtn(m.status === "absent", "danger")}
              >
                Absent
              </button>

              <button
                onClick={() => setStatus(m.id, "justified")}
                className={statusBtn(m.status === "justified", "warning")}
              >
                Justified
              </button>
            </div>
          </div>
        ))}
      </ModuleCard>
    </ModuleShell>
  );
}