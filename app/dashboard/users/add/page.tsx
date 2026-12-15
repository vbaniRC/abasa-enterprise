import { redirect } from "next/navigation";

/** Legacy browser insert path — use /dashboard/members/add instead. */
export default function UsersAddPage() {
  redirect("/dashboard/members/add");
}
