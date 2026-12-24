import Link from "next/link";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  listMembersForExport,
  listMembersForGroupedPrint,
} from "@/app/dashboard/members/_lib/actions";
import { membersExportMessages } from "@/app/dashboard/members/_lib/members-export-i18n";
import {
  membersPrintGroupLabel,
  membersPrintGroupStyles,
  membersPrintProgramLabel,
  membersPrintStyles,
} from "@/app/dashboard/members/_lib/members-export";
import {
  membersPrintCell,
  membersPrintColumnLabel,
  membersPrintDateLabel,
  parseMembersPrintColumns,
  type MembersPrintColumnId,
  type MembersPrintRow,
} from "@/app/dashboard/members/_lib/members-print-columns";
import {
  membersPrintGroupHeading,
  readMembersPrintByGroups,
  type MembersPrintGroupSection,
} from "@/app/dashboard/members/_lib/members-print-groups";
import { readMembersGroupSearchParam } from "@/app/dashboard/members/_lib/members-group-filter";
import type { MemberStatus } from "@/app/dashboard/members/_lib/types";
import { PrintMembersButton } from "@/app/dashboard/members/print/PrintMembersButton";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseStatus(value: string | undefined): MemberStatus | "all" {
  if (value === "active" || value === "inactive") return value;
  return "all";
}

function MembersPrintTable({
  columns,
  rows,
  emptyLabel,
}: {
  columns: readonly MembersPrintColumnId[];
  rows: readonly MembersPrintRow[];
  emptyLabel: string;
}) {
  return (
    <table className="mt-6">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column}>{membersPrintColumnLabel(column)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={columns.length}>{emptyLabel}</td>
          </tr>
        ) : (
          rows.map((row, index) => (
            <tr key={`${row.name}-${index}`}>
              {columns.map((column) => (
                <td key={column}>{membersPrintCell(row, column) || "—"}</td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

function MembersPrintGroupSections({
  columns,
  sections,
}: {
  columns: readonly MembersPrintColumnId[];
  sections: readonly MembersPrintGroupSection[];
}) {
  return (
    <>
      {sections.map((section) => (
        <section key={section.id} className="members-print-group">
          <h2 className="members-print-group-title">
            {membersPrintGroupHeading(section.name)}
          </h2>
          <MembersPrintTable
            columns={columns}
            rows={section.rows}
            emptyLabel=""
          />
        </section>
      ))}
    </>
  );
}

export default async function MembersPrintPage({ searchParams }: PageProps) {
  await requireClubManager();

  const messages = membersExportMessages();
  const columns = parseMembersPrintColumns(paramValue(searchParams?.columns));
  const printByGroups = readMembersPrintByGroups(searchParams?.byGroups);
  const query = {
    search: paramValue(searchParams?.search)?.trim() ?? "",
    status: parseStatus(paramValue(searchParams?.status)),
    program: paramValue(searchParams?.program)?.trim() ?? "",
    group: readMembersGroupSearchParam(searchParams?.group).trim(),
  };
  const grouped = printByGroups ? await listMembersForGroupedPrint(query) : null;
  const payload = grouped ?? (await listMembersForExport(query));
  const needsGroupSelection = Boolean(
    grouped && grouped.selectedGroupCount === 0
  );
  const groupSections = grouped?.sections ?? [];

  return (
    <main className="members-print mx-auto max-w-5xl bg-white px-6 py-8 text-neutral-900">
      <style>{`
        ${membersPrintStyles(columns)}
        ${groupSections.length > 0 ? membersPrintGroupStyles() : ""}
        @media print {
          aside, button[aria-label="Expand sidebar"], button[aria-label="Close sidebar"] {
            display: none !important;
          }
          .members-print-toolbar { display: none !important; }
          .members-print { max-width: none; padding: 0; }
          .members-print-footer { display: none; }
          [aria-label="ABASA Pulse"],
          button[aria-label="Open ABASA Pulse"] {
            display: none !important;
          }
        }
      `}</style>
      <div className="members-print-toolbar mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/members" className="text-sm font-semibold text-neutral-700">
          {messages.backToMembers}
        </Link>
        {needsGroupSelection ? null : <PrintMembersButton />}
      </div>
      {needsGroupSelection ? (
        <p className="text-sm font-semibold text-neutral-800" role="alert">
          {messages.selectAtLeastOneGroup}
        </p>
      ) : (
        <>
          <p className="members-print-brand">{messages.brand}</p>
          <h1>{messages.reportTitle}</h1>
          <dl className="members-print-meta">
            <div>
              <dt>{messages.club}</dt>
              <dd>{payload.clubName}</dd>
            </div>
            <div>
              <dt>{messages.programme}</dt>
              <dd>{membersPrintProgramLabel(payload.programName)}</dd>
            </div>
            <div>
              <dt>{messages.group}</dt>
              <dd>{membersPrintGroupLabel(payload.groupName)}</dd>
            </div>
            <div>
              <dt>{messages.reportDate}</dt>
              <dd>{membersPrintDateLabel(payload.exportedOn) || payload.exportedOn}</dd>
            </div>
            <div>
              <dt>{messages.totalMembers}</dt>
              <dd>{payload.rows.length}</dd>
            </div>
          </dl>
          {groupSections.length > 0 ? (
            <MembersPrintGroupSections columns={columns} sections={groupSections} />
          ) : (
            <MembersPrintTable
              columns={columns}
              rows={payload.rows}
              emptyLabel={messages.emptyMembers}
            />
          )}
          <p className="members-print-footer">{messages.brand}</p>
        </>
      )}
    </main>
  );
}
