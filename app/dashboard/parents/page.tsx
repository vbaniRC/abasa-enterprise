import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { listClubParentDirectory } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import { isFailure } from "@/app/dashboard/parents/_lib/parent-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: { q?: string };
};

export default async function ParentsPage({ searchParams }: PageProps) {
  const query = searchParams?.q ?? "";
  const directory = await listClubParentDirectory(query);

  return (
    <ModuleShell
      eyebrow="Parents"
      title="Parents"
      description="Parent contacts for this club."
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
                    <th className={ui.th}>Name</th>
                    <th className={ui.th}>Contact</th>
                    <th className={ui.th}>Linked members</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.parents.map((parent) => (
                    <tr key={parent.id} className={ui.tr}>
                      <td className={ui.td}>
                        <Link
                          href={`/dashboard/parents/${parent.id}`}
                          className={ui.link}
                        >
                          {parent.firstName} {parent.lastName}
                        </Link>
                      </td>
                      <td className={ui.td}>
                        <div>{parent.email || "No email"}</div>
                        <div className="text-content-muted">
                          {parent.phone || "No phone"}
                        </div>
                      </td>
                      <td className={ui.td}>{parent.linkedMemberCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
