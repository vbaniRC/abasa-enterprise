import Link from "next/link";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { listCoachesForExport } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { coachesExportMessages } from "@/app/dashboard/coaches/_lib/coaches-export-i18n";
import {
  coachesPrintSearchLabel,
  coachesPrintStyles,
} from "@/app/dashboard/coaches/_lib/coaches-export";
import {
  coachesPrintCell,
  coachesPrintColumnLabel,
  coachesPrintDateLabel,
  parseCoachesPrintColumns,
} from "@/app/dashboard/coaches/_lib/coaches-print-columns";
import { PrintCoachesButton } from "@/app/dashboard/coaches/print/PrintCoachesButton";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CoachesPrintPage({ searchParams }: PageProps) {
  await requireClubManager();

  const terminology = await loadClubCoachTerminology();
  const staff = resolveCoachTerminology(terminology, "en");
  const messages = coachesExportMessages("en", terminology);
  const columns = parseCoachesPrintColumns(paramValue(searchParams?.columns));
  let payload: Awaited<ReturnType<typeof listCoachesForExport>>;

  try {
    payload = await listCoachesForExport({
      q: paramValue(searchParams?.q),
      status: paramValue(searchParams?.status),
      program: paramValue(searchParams?.program),
      group: paramValue(searchParams?.group),
    });
  } catch {
    return (
      <main className="mx-auto max-w-5xl bg-white px-6 py-8 text-neutral-900">
        <p>{staff.couldNotLoad}</p>
        <Link href="/dashboard/coaches" className="text-sm font-semibold text-neutral-700">
          {messages.backToCoaches}
        </Link>
      </main>
    );
  }

  return (
    <main className="coaches-print mx-auto max-w-5xl bg-white px-6 py-8 text-neutral-900">
      <style>{`
        ${coachesPrintStyles(columns)}
        @media print {
          aside, button[aria-label="Expand sidebar"], button[aria-label="Close sidebar"] {
            display: none !important;
          }
          .coaches-print-toolbar { display: none !important; }
          .coaches-print { max-width: none; padding: 0; }
          .coaches-print-footer { display: none; }
        }
      `}</style>
      <div className="coaches-print-toolbar mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/coaches" className="text-sm font-semibold text-neutral-700">
          {messages.backToCoaches}
        </Link>
        <PrintCoachesButton />
      </div>
      <p className="coaches-print-brand">{messages.brand}</p>
      <h1>{messages.reportTitle}</h1>
      <dl className="coaches-print-meta">
        <div>
          <dt>{messages.club}</dt>
          <dd>{payload.clubName}</dd>
        </div>
        <div>
          <dt>{messages.search}</dt>
          <dd>{coachesPrintSearchLabel(payload.search, "en", terminology)}</dd>
        </div>
        <div>
          <dt>{messages.reportDate}</dt>
          <dd>{coachesPrintDateLabel(payload.exportedOn) || payload.exportedOn}</dd>
        </div>
        <div>
          <dt>{messages.totalCoaches}</dt>
          <dd>{payload.rows.length}</dd>
        </div>
      </dl>
      <table className="mt-6">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{coachesPrintColumnLabel(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {payload.rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>{messages.emptyCoaches}</td>
            </tr>
          ) : (
            payload.rows.map((row, index) => (
              <tr key={`${row.name}-${index}`}>
                {columns.map((column) => (
                  <td key={column}>{coachesPrintCell(row, column) || "—"}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      <p className="coaches-print-footer">{messages.brand}</p>
    </main>
  );
}
