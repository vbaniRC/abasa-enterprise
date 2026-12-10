import { redirect } from "next/navigation";

export default function AttendanceTodayRedirectPage() {
  redirect("/dashboard/attendance");
}
