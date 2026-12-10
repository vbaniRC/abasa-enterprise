import { redirect } from "next/navigation";

/**
 * Legacy singular Add Schedule route.
 * Active create flow lives at /dashboard/schedules/add.
 */
export default function LegacyAddScheduleRedirectPage() {
  redirect("/dashboard/schedules/add");
}
