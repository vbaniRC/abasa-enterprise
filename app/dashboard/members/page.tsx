import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
} from "@heroicons/react/24/outline";

import { ModuleChip, ui } from "@/app/dashboard/_components/ModuleShell";
import { GroupFilter } from "@/app/dashboard/members/_components/GroupFilter";
import { MemberRow } from "@/app/dashboard/members/_components/MemberRow";
import { MembersToolbar } from "@/app/dashboard/members/_components/MembersToolbar";
import { ProgramFilter } from "@/app/dashboard/members/_components/ProgramFilter";
import { SearchBar } from "@/app/dashboard/members/_components/SearchBar";
import { StatusFilter } from "@/app/dashboard/members/_components/StatusFilter";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import {
  EmptyMembersState,
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { getMembers } from "@/app/dashboard/members/_lib/actions";
import { withMemberPhotoUrls } from "@/app/dashboard/members/_lib/photo-display";
import type { MemberStatus } from "@/app/dashboard/members/_lib/types";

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

/** Deterministic table label — UTC calendar day, never browser-local TZ. */
function formatMemberCreatedAt(value: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function MembersPage({ searchParams }: PageProps) {
  const search = paramValue(searchParams?.search)?.trim() ?? "";
  const status = parseStatus(paramValue(searchParams?.status));
  const program = paramValue(searchParams?.program)?.trim() ?? "";
  const group = paramValue(searchParams?.group)?.trim() ?? "";
  const page = Math.max(1, Number(paramValue(searchParams?.page) ?? "1") || 1);
  const result = await getMembers({ page, search, status, program, group });

  // Drop invalid/cross-club program or group URL values so filters and pagination
  // never keep a parameter the server refused to apply.
  if (program !== result.program || group !== result.group) {
    redirect(
      buildMembersHref({
        search: result.search,
        status: result.status,
        program: result.program,
        group: result.group,
        page: result.page,
      })
    );
  }

  const members = await withMemberPhotoUrls(result.members);

  const selectedGroupProgramId =
    result.groups.find((item) => item.id === result.group)?.programId ?? "";

  const filterParams = {
    search: result.search,
    status: result.status,
    program: result.program,
    group: result.group,
  };

  const filtersActive = Boolean(
    result.search ||
      (result.status && result.status !== "all") ||
      result.program ||
      result.group
  );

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
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <p className={ui.kicker}>Directory</p>
            <h2 className="mt-2 text-2xl font-semibold text-heading">
              Club members
            </h2>
          </div>
          <MembersToolbar
            search={<SearchBar defaultValue={result.search} />}
            filters={
              <>
                <ProgramFilter
                  programs={result.programs}
                  value={result.program}
                  search={result.search}
                  status={result.status}
                  group={result.group}
                  selectedGroupProgramId={selectedGroupProgramId}
                />
                <GroupFilter
                  groups={result.groups}
                  value={result.group}
                  search={result.search}
                  status={result.status}
                  program={result.program}
                />
                <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                  <p className={ui.label}>Status</p>
                  <div className="mt-2 overflow-x-auto">
                    <StatusFilter value={result.status} />
                  </div>
                </div>
              </>
            }
            filtersActive={filtersActive}
            resultCount={result.count}
          />
        </div>
      </MembersCard>

      <MembersCard>
        {!result.clubFound ? (
          <EmptyMembersState
            title="Club not found"
            message="Your profile is not assigned to a club yet, so members cannot be listed."
          />
        ) : result.members.length === 0 ? (
          <EmptyMembersState
            title="No members match your search."
            message="Try adjusting your search or filters."
          />
        ) : (
          <div className="overflow-x-auto rounded-3xl border border-panel">
            <table className="w-full min-w-[820px] text-left">
              <thead className="bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle">
                <tr>
                  <th className="px-5 py-4 font-semibold">Name</th>
                  <th className="px-5 py-4 font-semibold">Email</th>
                  <th className="px-5 py-4 font-semibold">Phone</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="px-5 py-4 font-semibold">Created at</th>
                  <th className="px-5 py-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-panel">
                {members.map((member) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    createdAtLabel={formatMemberCreatedAt(member.created_at)}
                  />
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
              href={buildMembersHref({
                ...filterParams,
                page: Math.max(1, result.page - 1),
              })}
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
              href={buildMembersHref({
                ...filterParams,
                page: Math.min(result.totalPages, result.page + 1),
              })}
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
