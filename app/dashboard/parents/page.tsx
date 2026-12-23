import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { listClubParentDirectory } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import { isFailure } from "@/app/dashboard/parents/_lib/parent-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: { q?: string; page?: string };
};

export default async function ParentsPage({ searchParams }: PageProps) {
  const query = searchParams?.q ?? "";
  const page = searchParams?.page ?? "1";
  const directory = await listClubParentDirectory(query, page);

  return (
    <ModuleShell
      eyebrow="Parents & Guardians"
      title="Parents & Guardians"
      description="Parent and guardian contacts for this club. A contact is not a login."
      action={
        <div className="flex flex-wrap gap-3">
          <Link href="/dashboard/parents/import" className={ui.btnSecondary}>
            Import Excel
          </Link>
          <Link href="/dashboard/parents/new" className={ui.btnPrimary}>
            Add Parent
          </Link>
        </div>
      }
    >
      {isFailure(directory) ? (
        <ModuleCard title="Parent management">
          <p className="text-content-muted">
            {directory.message === PARENT_MANAGEMENT_PREPARED_MESSAGE
              ? PARENT_MANAGEMENT_PREPARED_MESSAGE
              : directory.message}
          </p>
        </ModuleCard>
      ) : (
        <ModuleCard title="Directory">
          <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className={ui.label} htmlFor="parent-directory-search">
                Search by name or email
              </label>
              <input
                id="parent-directory-search"
                name="q"
                defaultValue={query}
                className={ui.input}
                autoComplete="off"
              />
            </div>
            <button type="submit" className={ui.btnSecondary}>
              Search
            </button>
          </form>
          {directory.parents.length === 0 ? (
            <p className="mt-6 text-sm text-content-subtle">
              No matching parents in this club.
            </p>
          ) : (
            <div className={`${ui.tableWrap} mt-6`}>
              <table className={ui.table}>
                <thead className={ui.thead}>
                  <tr>
                    <th className={ui.th}>Parent name</th>
                    <th className={ui.th}>Email</th>
                    <th className={ui.th}>Phone</th>
                    <th className={ui.th}>Linked children</th>
                    <th className={ui.th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.parents.map((parent) => (
                    <tr key={parent.id} className={ui.tr}>
                      <td className={ui.td}>
                        {parent.firstName} {parent.lastName}
                      </td>
                      <td className={ui.td}>{parent.email || "No email"}</td>
                      <td className={ui.td}>{parent.phone || "No phone"}</td>
                      <td className={ui.td}>{parent.linkedMemberCount}</td>
                      <td className={ui.td}>
                        <div className="flex flex-wrap gap-3">
                          <Link href={`/dashboard/parents/${parent.id}`} className={ui.link}>
                            View
                          </Link>
                          <Link href={`/dashboard/parents/${parent.id}`} className={ui.link}>
                            Edit
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between text-sm text-content-muted">
            <span>
              Page {directory.page} of {directory.totalPages}
            </span>
            <div className="flex gap-3">
              {directory.page > 1 ? (
                <Link
                  href={`/dashboard/parents?q=${encodeURIComponent(query)}&page=${directory.page - 1}`}
                  className={ui.link}
                >
                  Previous
                </Link>
              ) : null}
              {directory.page < directory.totalPages ? (
                <Link
                  href={`/dashboard/parents?q=${encodeURIComponent(query)}&page=${directory.page + 1}`}
                  className={ui.link}
                >
                  Next
                </Link>
              ) : null}
            </div>
          </div>
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
