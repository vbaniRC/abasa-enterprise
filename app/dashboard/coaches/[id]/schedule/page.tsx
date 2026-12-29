"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type ScheduleRow = {
  id: string;
  group_id: string | null;
  location_id: string | null;
  weekday: number;
  start_time: string;
  end_time: string;
  groupName: string;
  locationName: string;
  status: string;
  acceptanceId?: string;
};

export default function CoachSchedulePage({ params }) {
  const { id: coachId } = params;
  const staff = useCoachTerminology();
  const supabase = useMemo(() => createClient(), []);

  const [items, setItems] = useState<ScheduleRow[]>([]);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      const { data: schedule } = await supabase
        .from("schedule")
        .select("*")
        .eq("coach_id", coachId)
        .order("weekday", { ascending: true })
        .order("start_time", { ascending: true });

      const { data: groups } = await supabase.from("groups").select("id, name");

      const { data: locations } = await supabase
        .from("locations")
        .select("id, name");

      const { data: acceptance } = await supabase
        .from("schedule_acceptance")
        .select("*")
        .eq("coach_id", coachId);

      if (cancelled) {
        return;
      }

      const groupRows = (groups ?? []) as Array<{ id: string; name: string }>;
      const locationRows = (locations ?? []) as Array<{ id: string; name: string }>;
      const acceptanceRows = (acceptance ?? []) as Array<{
        id: string;
        schedule_id: string;
        status: string;
      }>;
      const scheduleRows = (schedule ?? []) as Array<{
        id: string;
        group_id: string | null;
        location_id: string | null;
        weekday: number;
        start_time: string;
        end_time: string;
      }>;

      setItems(
        scheduleRows.map((s) => {
          const group = groupRows.find((g) => g.id === s.group_id);
          const location = locationRows.find((l) => l.id === s.location_id);
          const acc = acceptanceRows.find((a) => a.schedule_id === s.id);

          return {
            ...s,
            groupName: group?.name || "—",
            locationName: location?.name || "—",
            status: acc?.status || "pending",
            acceptanceId: acc?.id,
          };
        })
      );
    }

    void loadData();

    return () => {
      cancelled = true;
    };
  }, [coachId, supabase, reloadToken]);

  const updateStatus = async (
    scheduleId: string,
    status: "accepted" | "rejected"
  ) => {
    const { data: existing } = await supabase
      .from("schedule_acceptance")
      .select("*")
      .eq("schedule_id", scheduleId)
      .eq("coach_id", coachId)
      .maybeSingle();

    if (existing) {
      await supabase
        .from("schedule_acceptance")
        .update({
          status,
          responded_at: new Date().toISOString(),
        } as never)
        .eq("id", (existing as { id: string }).id);
    } else {
      await supabase.from("schedule_acceptance").insert([
        {
          schedule_id: scheduleId,
          coach_id: coachId,
          status,
          responded_at: new Date().toISOString(),
        } as never,
      ]);
    }

    setReloadToken((token) => token + 1);
  };

  const statusClass = (status: string) => {
    if (status === "accepted") return "border-success/25 bg-success/10 text-success";
    if (status === "rejected") return "border-danger/25 bg-danger/10 text-danger";
    return "border-warning/25 bg-warning/10 text-warning";
  };

  return (
    <ModuleShell
      eyebrow={staff.nav}
      title="My Schedule"
      description="Review assigned sessions and accept or reject each slot."
    >
      <ModuleCard>
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>Location</th>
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
                  <td className={ui.td}>{s.groupName}</td>
                  <td className={ui.td}>{WEEKDAYS[s.weekday - 1] || s.weekday}</td>
                  <td className={ui.td}>
                    {s.start_time} – {s.end_time}
                  </td>
                  <td className={ui.td}>
                    <span
                      className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${statusClass(s.status)}`}
                    >
                      {s.status.charAt(0).toUpperCase() + s.status.slice(1)}
                    </span>
                  </td>
                  <td className={`${ui.td} space-x-2`}>
                    <button
                      onClick={() => updateStatus(s.id, "accepted")}
                      className={ui.btnSecondary}
                    >
                      Accept
                    </button>
                    <button
                      onClick={() => updateStatus(s.id, "rejected")}
                      className={ui.btnDanger}
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              ))}

              {items.length === 0 && (
                <tr>
                  <td className={`${ui.td} text-center text-content-subtle`} colSpan={6}>
                    No schedule entries.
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
