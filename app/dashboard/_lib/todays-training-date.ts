import { clubLocalTodayIso } from "@/app/dashboard/_lib/dashboard-welcome";

/**
 * Club-local calendar "today" for Today's Training (Europe/Zagreb).
 * Pure helper — safe to import from tests and the server loader.
 */
export function todaysTrainingDateIso(now: Date = new Date()) {
  return clubLocalTodayIso(now);
}
