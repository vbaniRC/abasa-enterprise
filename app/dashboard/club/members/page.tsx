import Link from "next/link";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";

import {
  ClubCard,
  ClubShell,
  EmptyClubState,
} from "@/app/dashboard/club/_components/ClubShell";
import { MemberSearch } from "@/app/dashboard/club/_components/MemberSearch";
import { getClubContext, getClubMembers } from "@/app/dashboard/club/_lib/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

const PAGE_SIZE = 10;

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatDate(value?: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function pageHref(page: number, search: string) {
  const params = new URLSearchParams({ page: String(page) });

  if (search) {
    params.set("search", search);
  }

  return `/dashboard/club/members?${params.toString()}`;
}

export default async function ClubMembersPage({ searchParams }: PageProps) {
  const { club, supabase } = await getClubContext();

  if (!club) {
    return <EmptyClubState />;
  }

  const search = paramValue(searchParams?.search)?.trim() ?? "";
  const page = Math.max(1, Number(paramValue(searchParams?.page) ?? "1") || 1);
  const { members, count } = await getClubMembers(supabase, club.id, {
    page,
    search,
    pageSize: PAGE_SIZE,
  });
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  return (
    <ClubShell
      title="Club members"
      description="Search and page through member profiles assigned to this single club."
      backHref="/dashboard/club"
    >
      <ClubCard>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-content-faint">
              Members
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-heading">
              {count} total
            </h2>
          </div>
          <div className="w-full lg:max-w-xl">
            <MemberSearch defaultValue={search} />
          </div>
        </div>
      </ClubCard>

      <ClubCard>
        <div className="overflow-hidden rounded-3xl border border-panel">
          <table className="w-full min-w-[760px] text-left">
            <thead className="bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle">
              <tr>
                <th className="px-5 py-4 font-semibold">Name</th>
                <th className="px-5 py-4 font-semibold">Email</th>
                <th className="px-5 py-4 font-semibold">Status</th>
                <th className="px-5 py-4 font-semibold">Joined</th>
                <th className="px-5 py-4 font-semibold">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-panel">
              {members.map((member) => (
                <tr key={member.id} className="bg-panel-inset">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="rounded-2xl bg-panel-chip p-2">
                        <UserGroupIcon className="h-5 w-5 text-accent-strong" />
                      </div>
                      <span className="font-semibold text-heading">
                        {member.full_name || "-"}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-content-muted">
                    {member.email || "-"}
                  </td>
                  <td className="px-5 py-4">
                    <span className="rounded-full border border-success/25 bg-success/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-success">
                      {member.display_status}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-content-muted">
                    {formatDate(member.display_joined_at)}
                  </td>
                  <td className="px-5 py-4">
                    <Link
                      href={`/dashboard/club/members/${member.id}`}
                      className="text-sm font-semibold text-accent-strong transition hover:text-heading"
                    >
                      View placeholder
                    </Link>
                  </td>
                </tr>
              ))}

              {members.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="bg-panel-inset px-5 py-10 text-center text-content-subtle"
                  >
                    No members found.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-content-subtle">
            Page {Math.min(page, totalPages)} of {totalPages}
          </p>
          <div className="flex gap-3">
            <Link
              href={pageHref(Math.max(1, page - 1), search)}
              aria-disabled={page <= 1}
              className={`inline-flex items-center gap-2 rounded-full border border-panel px-4 py-2 text-sm font-semibold transition ${
                page <= 1
                  ? "pointer-events-none text-content-faint"
                  : "text-content-muted hover:border-panel-strong hover:text-heading"
              }`}
            >
              <ChevronLeftIcon className="h-4 w-4" />
              Previous
            </Link>
            <Link
              href={pageHref(Math.min(totalPages, page + 1), search)}
              aria-disabled={page >= totalPages}
              className={`inline-flex items-center gap-2 rounded-full border border-panel px-4 py-2 text-sm font-semibold transition ${
                page >= totalPages
                  ? "pointer-events-none text-content-faint"
                  : "text-content-muted hover:border-panel-strong hover:text-heading"
              }`}
            >
              Next
              <ChevronRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </ClubCard>
    </ClubShell>
  );
}
