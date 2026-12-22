import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { listMembersForExport } from "@/app/dashboard/members/_lib/actions";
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

  const payload = await listMembersForExport({
    search: paramValue(searchParams?.search)?.trim() ?? "",
    status: parseStatus(paramValue(searchParams?.status)),
    program: paramValue(searchParams?.program)?.trim() ?? "",
    group: paramValue(searchParams?.group)?.trim() ?? "",
  });

  return (
    <main className="members-print mx-auto max-w-4xl bg-white px-6 py-8 text-neutral-900">
      <style>{`
        @page { size: A4; margin: 16mm; }
        @media print {
          aside, button[aria-label="Expand sidebar"], button[aria-label="Close sidebar"] {
            display: none !important;
          }
          .members-print-toolbar { display: none !important; }
          .members-print { max-width: none; padding: 0; }
        }
        .members-print table { width: 100%; border-collapse: collapse; }
        .members-print thead { display: table-header-group; }
        .members-print tr { break-inside: avoid; page-break-inside: avoid; }
        .members-print th, .members-print td {
          border-bottom: 1px solid #d4d4d4;
          padding: 8px;
          text-align: left;
          font-size: 13px;
        }
      `}</style>
      <div className="members-print-toolbar mb-6 flex flex-wrap items-center justify-between gap-3">
        <a href="/dashboard/members" className="text-sm font-semibold text-neutral-700">
          Back to members
        </a>
        <PrintMembersButton />
      </div>
      <h1 className="text-2xl font-semibold">{payload.clubName}</h1>
      <p className="mt-1 text-sm text-neutral-600">Members · {payload.exportedOn}</p>
      <table className="mt-6">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Phone</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {payload.rows.length === 0 ? (
            <tr>
              <td colSpan={4}>No members match the current filters.</td>
            </tr>
          ) : (
            payload.rows.map((row, index) => (
              <tr key={`${row.name}-${index}`}>
                <td>{row.name || "—"}</td>
                <td>{row.email || "—"}</td>
                <td>{row.phone || "—"}</td>
                <td>{row.status}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </main>
  );
}
