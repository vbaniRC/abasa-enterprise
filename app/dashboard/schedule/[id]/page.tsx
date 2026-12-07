"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";

const WEEKDAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

export default function EditSchedulePage({ params }) {
  const router = useRouter();
  const { id } = params;

  const [groups, setGroups] = useState([]);
  const [coaches, setCoaches] = useState([]);
  const [locations, setLocations] = useState([]);
  const [form, setForm] = useState<any>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    const { data: groupsData } = await supabase
      .from("groups")
      .select("id, name");

    const { data: coachesData } = await supabase
      .from("coaches")
      .select("id, first_name, last_name");

    const { data: locationsData } = await supabase
      .from("locations")
      .select("id, name");

    const { data: scheduleData } = await supabase
      .from("schedule")
      .select("*")
      .eq("id", id)
      .single();

    setGroups(groupsData || []);
    setCoaches(coachesData || []);
    setLocations(locationsData || []);
    setForm(scheduleData);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: name === "weekday" ? Number(value) : value,
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();

    await supabase
      .from("schedule")
      .update({
        group_id: form.group_id,
        coach_id: form.coach_id,
        location_id: form.location_id,
        weekday: form.weekday,
        start_time: form.start_time,
        end_time: form.end_time,
      })
      .eq("id", id);

    router.push("/schedule");
  };

  const handleDelete = async () => {
    // prvo obriši acceptance, onda schedule
    await supabase
      .from("schedule_acceptance")
      .delete()
      .eq("schedule_id", id);

    await supabase.from("schedule").delete().eq("id", id);

    router.push("/schedule");
  };

  if (!form) {
    return (
      <ModuleShell
        eyebrow="Schedule"
        title="Edit Schedule"
        description="Update session timing, location, and assignments."
        backHref="/dashboard/schedule"
      >
        <ModuleCard>
          <p className="text-content-muted">Loading...</p>
        </ModuleCard>
      </ModuleShell>
    );
  }

  return (
    <ModuleShell
      eyebrow="Schedule"
      title="Edit Schedule"
      description="Update session timing, location, and assignments."
      backHref="/dashboard/schedule"
    >
      <ModuleCard className="max-w-xl">
        <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className={ui.label}>Location</label>
          <select
            name="location_id"
            className={ui.input}
            value={form.location_id}
            onChange={handleChange}
            required
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={ui.label}>Coach</label>
          <select
            name="coach_id"
            className={ui.input}
            value={form.coach_id}
            onChange={handleChange}
            required
          >
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.first_name} {c.last_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={ui.label}>Group</label>
          <select
            name="group_id"
            className={ui.input}
            value={form.group_id}
            onChange={handleChange}
            required
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={ui.label}>Day</label>
          <select
            name="weekday"
            className={ui.input}
            value={form.weekday}
            onChange={handleChange}
            required
          >
            {WEEKDAYS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-4">
          <div className="flex-1">
            <label className={ui.label}>Start Time</label>
            <input
              type="time"
              name="start_time"
              className={ui.input}
              value={form.start_time}
              onChange={handleChange}
              required
            />
          </div>

          <div className="flex-1">
            <label className={ui.label}>End Time</label>
            <input
              type="time"
              name="end_time"
              className={ui.input}
              value={form.end_time}
              onChange={handleChange}
              required
            />
          </div>
        </div>

        <button type="submit" className={ui.btnPrimary}>
          Save Changes
        </button>
      </form>

      <button onClick={handleDelete} className={`mt-6 ${ui.btnDanger}`}>
        Delete Schedule
      </button>
      </ModuleCard>
    </ModuleShell>
  );
}
