import { redirect } from "next/navigation";

type PageProps = {
  params: { id: string };
};

/** Legacy browser edit/delete path — use /dashboard/members/[id] instead. */
export default function UsersEditPage({ params }: PageProps) {
  redirect(`/dashboard/members/${params.id}`);
}
