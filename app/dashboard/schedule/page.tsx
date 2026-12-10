import { redirect } from "next/navigation";

/**
 * Legacy singular Schedule list.
 * Active Schedules UX lives at /dashboard/schedules.
 */
export default function LegacyScheduleRedirectPage() {
  redirect("/dashboard/schedules");
}
