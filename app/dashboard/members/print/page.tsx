import Link from "next/link";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { listMembersForExport } from "@/app/dashboard/members/_lib/actions";
import {
  membersPrintGroupLabel,
  membersPrintProgramLabel,
  membersPrintStyles,
} from "@/app/dashboard/members/_lib/members-export";
import {
  membersPrintCell,
  membersPrintColumnLabel,
  parseMembersPrintColumns,
} from "@/app/dashboard/members/_lib/members-print-columns";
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

export default async function MembersPrintPage({ searchParams }: PageProps) {
  await requireClubManager();

  const columns = parseMembersPrintColumns(paramValue(searchParams?.columns));
  const payload = await listMembersForExport({
    search: paramValue(searchParams?.search)?.trim() ?? "",
    status: parseStatus(paramValue(searchParams?.status)),
    program: paramValue(searchParams?.program)?.trim() ?? "",
    group: paramValue(searchParams?.group)?.trim() ?? "",
  });
  const autoPrint = paramValue(searchParams?.print) === "1";

  return (
    <main className="members-print mx-auto max-w-5xl bg-white px-6 py-8 text-neutral-900">
      <style>{`
        ${membersPrintStyles(columns)}
        @media print {
          aside, button[aria-label="Expand sidebar"], button[aria-label="Close sidebar"] {
            display: none !important;
          }
          .members-print-toolbar { display: none !important; }
          .members-print { max-width: none; padding: 0; }
          .members-print-footer { display: none; }
        }
      `}</style>
      <div className="members-print-toolbar mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/members" className="text-sm font-semibold text-neutral-700">
          Back to members
        </Link>
        <PrintMembersButton autoPrint={autoPrint} />
      </div>
      <p className="members-print-brand">ABASA Enterprise</p>
      <h1>POPIS ČLANOVA</h1>
      <p className="members-print-club">{payload.clubName}</p>
      <dl className="members-print-meta">
        <div>
          <dt>Program</dt>
          <dd>{membersPrintProgramLabel(payload.programName)}</dd>
        </div>
        <div>
          <dt>Grupa</dt>
          <dd>{membersPrintGroupLabel(payload.groupName)}</dd>
        </div>
        <div>
          <dt>Datum izrade</dt>
          <dd>{payload.exportedOn}</dd>
        </div>
        <div>
          <dt>Ukupno članova</dt>
          <dd>{payload.rows.length}</dd>
        </div>
      </dl>
      <table className="mt-6">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{membersPrintColumnLabel(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {payload.rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>
                Nema članova koji odgovaraju trenutačnim filtrima.
              </td>
            </tr>
          ) : (
            payload.rows.map((row, index) => (
              <tr key={`${row.name}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{membersPrintCell(row, column) || "—"}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      <p className="members-print-footer">ABASA Enterprise</p>
    </main>
  );
}
