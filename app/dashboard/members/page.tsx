import Link from "next/link";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  PlusIcon,
} from "@heroicons/react/24/outline";

import {
  ModuleChip,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { SearchBar } from "@/app/dashboard/members/_components/SearchBar";
import { StatusFilter } from "@/app/dashboard/members/_components/StatusFilter";
import {
  EmptyMembersState,
  MembersCard,
  MembersShell,
  StatusBadge,
} from "@/app/dashboard/members/_components/member-ui";
import { getMembers } from "@/app/dashboard/members/_lib/actions";
import { withMemberPhotoUrls } from "@/app/dashboard/members/_lib/photo-display";
import type { MemberStatus } from "@/app/dashboard/members/_lib/types";
import { MemberAvatar } from "@/components/member/MemberAvatar";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseStatus(value: string | undefined): MemberStatus | "all" {
  if (value === "active" || value === "inactive" || value === "pending") {
    return value;
  }

  return "all";
}

function formatDate(value: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function pageHref(page: number, search: string, status: MemberStatus | "all") {
  const params = new URLSearchParams({ page: String(page) });

  if (search) {
    params.set("search", search);
  }

  if (status !== "all") {
    params.set("status", status);
  }

  return `/dashboard/members?${params.toString()}`;
}

export default async function MembersPage({ searchParams }: PageProps) {
  const search = paramValue(searchParams?.search)?.trim() ?? "";
  const status = parseStatus(paramValue(searchParams?.status));
  const page = Math.max(1, Number(paramValue(searchParams?.page) ?? "1") || 1);
  const result = await getMembers({ page, search, status });
  const members = await withMemberPhotoUrls(result.members);

  return (
    <MembersShell
      title="Members"
      description="Search, filter, and review members assigned to your authenticated club."
      action={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <ModuleChip>
            <p className="font-semibold text-heading">{result.count} members</p>
            <p className="mt-1">Single-club member directory</p>
          </ModuleChip>
          <Link href="/dashboard/members/add" className={ui.btnPrimary}>
            <PlusIcon className="h-5 w-5" />
            Add Member
          </Link>
        </div>
      }
    >
      <MembersCard>
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className={ui.kicker}>Directory</p>
            <h2 className="mt-2 text-2xl font-semibold text-heading">
              Club members
            </h2>
          </div>
          <div className="flex w-full flex-col gap-4 xl:max-w-3xl">
            <SearchBar defaultValue={result.search} />
            <StatusFilter value={result.status} />
          </div>
        </div>
      </MembersCard>

      <MembersCard>
        {!result.clubFound ? (
          <EmptyMembersState
            title="Club not found"
            message="Your profile is not assigned to a club yet, so members cannot be listed."
          />
        ) : result.members.length === 0 ? (
          <EmptyMembersState message="No members match the current search and filters." />
        ) : (
          <div className="overflow-hidden rounded-3xl border border-panel">
            <table className="w-full min-w-[820px] text-left">
              <thead className="bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle">
                <tr>
                  <th className="px-5 py-4 font-semibold">Name</th>
                  <th className="px-5 py-4 font-semibold">Email</th>
                  <th className="px-5 py-4 font-semibold">Phone</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="px-5 py-4 font-semibold">Created at</th>
                  <th className="px-5 py-4 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-panel">
                {members.map((member) => (
                  <tr key={member.id} className="bg-panel-inset">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <MemberAvatar
                          firstName={member.first_name}
                          lastName={member.last_name}
                          photoUrl={member.photoUrl}
                          size="sm"
                        />
                        <span className="font-semibold text-heading">
                          {member.first_name} {member.last_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-content-muted">
                      {member.email || "-"}
                    </td>
                    <td className="px-5 py-4 text-content-muted">
                      {member.phone || "-"}
                    </td>
                    <td className="px-5 py-4">
                      <StatusBadge status={member.status} />
                    </td>
                    <td className="px-5 py-4 text-content-muted">
                      {formatDate(member.created_at)}
                    </td>
                    <td className="px-5 py-4">
                      <Link
                        href={`/dashboard/members/${member.id}`}
                        className="inline-flex items-center gap-2 text-sm font-semibold text-accent-strong transition hover:text-heading"
                      >
                        <EyeIcon className="h-4 w-4" />
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-content-subtle">
            Page {Math.min(result.page, result.totalPages)} of{" "}
            {result.totalPages}
          </p>
          <div className="flex gap-3">
            <Link
              href={pageHref(Math.max(1, result.page - 1), result.search, result.status)}
              aria-disabled={result.page <= 1}
              className={`inline-flex items-center gap-2 rounded-full border border-panel px-4 py-2 text-sm font-semibold transition ${
                result.page <= 1
                  ? "pointer-events-none text-content-faint"
                  : "text-content-muted hover:border-panel-strong hover:text-heading"
              }`}
            >
              <ChevronLeftIcon className="h-4 w-4" />
              Previous
            </Link>
            <Link
              href={pageHref(
                Math.min(result.totalPages, result.page + 1),
                result.search,
                result.status
              )}
              aria-disabled={result.page >= result.totalPages}
              className={`inline-flex items-center gap-2 rounded-full border border-panel px-4 py-2 text-sm font-semibold transition ${
                result.page >= result.totalPages
                  ? "pointer-events-none text-content-faint"
                  : "text-content-muted hover:border-panel-strong hover:text-heading"
              }`}
            >
              Next
              <ChevronRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </MembersCard>
    </MembersShell>
  );
}
