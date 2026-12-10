import { redirect } from "next/navigation";

export default function AttendanceMemberRedirectPage() {
  redirect("/dashboard/attendance");
}