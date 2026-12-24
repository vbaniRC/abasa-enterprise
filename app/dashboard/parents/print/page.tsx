import Link from "next/link";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { listParentsForExport } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { parentsExportMessages } from "@/app/dashboard/parents/_lib/parents-export-i18n";
import {
  parentsPrintSearchLabel,
  parentsPrintStyles,
} from "@/app/dashboard/parents/_lib/parents-export";
import {
  parentsPrintCell,
  parentsPrintColumnLabel,
  parentsPrintDateLabel,
  parseParentsPrintColumns,
} from "@/app/dashboard/parents/_lib/parents-print-columns";
import { PrintParentsButton } from "@/app/dashboard/parents/print/PrintParentsButton";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ParentsPrintPage({ searchParams }: PageProps) {
  await requireClubManager();

  const messages = parentsExportMessages();
  const columns = parseParentsPrintColumns(paramValue(searchParams?.columns));
  const search = paramValue(searchParams?.q)?.trim() ?? "";
  const member = paramValue(searchParams?.member)?.trim() ?? "";
  const payload = await listParentsForExport(search, member);

  return (
    <main className="parents-print mx-auto max-w-5xl bg-white px-6 py-8 text-neutral-900">
      <style>{`
        ${parentsPrintStyles(columns)}
        @media print {
          aside, button[aria-label="Expand sidebar"], button[aria-label="Close sidebar"] {
            display: none !important;
          }
          .parents-print-toolbar { display: none !important; }
          .parents-print { max-width: none; padding: 0; }
          .parents-print-footer { display: none; }
        }
      `}</style>
      <div className="parents-print-toolbar mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/parents" className="text-sm font-semibold text-neutral-700">
          {messages.backToParents}
        </Link>
        <PrintParentsButton />
      </div>
      <p className="parents-print-brand">{messages.brand}</p>
      <h1>{messages.reportTitle}</h1>
      <dl className="parents-print-meta">
        <div>
          <dt>{messages.club}</dt>
          <dd>{payload.clubName}</dd>
        </div>
        <div>
          <dt>{messages.search}</dt>
          <dd>{parentsPrintSearchLabel(payload.search)}</dd>
        </div>
        <div>
          <dt>{messages.reportDate}</dt>
          <dd>{parentsPrintDateLabel(payload.exportedOn) || payload.exportedOn}</dd>
        </div>
        <div>
          <dt>{messages.totalParents}</dt>
          <dd>{payload.rows.length}</dd>
        </div>
      </dl>
      <table className="mt-6">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{parentsPrintColumnLabel(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {payload.rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>{messages.emptyParents}</td>
            </tr>
          ) : (
            payload.rows.map((row, index) => (
              <tr key={`${row.name}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{parentsPrintCell(row, column) || "—"}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      <p className="parents-print-footer">{messages.brand}</p>
    </main>
  );
}
