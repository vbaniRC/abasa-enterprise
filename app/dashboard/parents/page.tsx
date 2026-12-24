import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { ParentsDirectoryActions } from "@/app/dashboard/parents/_components/ParentsDirectoryActions";
import { listClubParentDirectory } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import { isFailure } from "@/app/dashboard/parents/_lib/parent-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: { q?: string; member?: string; page?: string };
};

function directoryHref(query: string, member: string, page: number) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (member) params.set("member", member);
  if (page > 1) params.set("page", String(page));
  const suffix = params.toString();
  return suffix ? `/dashboard/parents?${suffix}` : "/dashboard/parents";
}

export default async function ParentsPage({ searchParams }: PageProps) {
  const query = searchParams?.q ?? "";
  const member = searchParams?.member ?? "";
  const page = searchParams?.page ?? "1";
  const directory = await listClubParentDirectory(query, page, member);

  return (
    <ModuleShell
      eyebrow="Parents & Guardians"
      title="Parents & Guardians"
      description="Parent and guardian contacts for this club. A contact is not a login."
      heroOverflowVisible
      action={<ParentsDirectoryActions search={query} member={member} />}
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
          <form method="get" className="grid gap-3 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
            <div>
              <label className={ui.label} htmlFor="parent-directory-search">
                Search by name, email, or phone
              </label>
              <input
                id="parent-directory-search"
                name="q"
                defaultValue={query}
                className={ui.input}
                autoComplete="off"
              />
            </div>
            <div>
              <label className={ui.label} htmlFor="parent-directory-member">
                Filter by linked member
              </label>
              <input
                id="parent-directory-member"
                name="member"
                defaultValue={member}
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
                    <th className={ui.th}>Full name</th>
                    <th className={ui.th}>Email</th>
                    <th className={ui.th}>Phone</th>
                    <th className={ui.th}>Linked members</th>
                    <th className={ui.th}>Relationship</th>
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
                      <td className={ui.td}>{parent.linkedMembers || "None"}</td>
                      <td className={ui.td}>{parent.relationships || "None"}</td>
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
                  href={directoryHref(query, member, directory.page - 1)}
                  className={ui.link}
                >
                  Previous
                </Link>
              ) : null}
              {directory.page < directory.totalPages ? (
                <Link
                  href={directoryHref(query, member, directory.page + 1)}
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
