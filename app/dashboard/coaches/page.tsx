import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { listCoachContacts } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { COACH_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/coaches/_lib/coach-management-gate";
import { coachSearchTerm, isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: { q?: string | string[] };
};

export default async function CoachesPage({ searchParams }: PageProps) {
  const query = coachSearchTerm(searchParams?.q);
  const directory = await listCoachContacts(query);

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Coaches"
      description="Coach contacts for this club. A contact is not a login account."
    >
      <div className="mb-4">
        <Link href="/dashboard/coaches/new" className={ui.btnPrimary}>
          Add Coach
        </Link>
      </div>
      {isFailure(directory) ? (
        <ModuleCard title="Coach management">
          <p className="text-content-muted">{directory.message}</p>
        </ModuleCard>
      ) : (
        <ModuleCard title="Directory">
          <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className={ui.label} htmlFor="coach-directory-search">
                Search by name or email
              </label>
              <input
                id="coach-directory-search"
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
          {directory.coaches.length === 0 ? (
            <p className="mt-6 text-sm text-content-subtle">
              {query.trim()
                ? "No matching coaches."
                : "No coaches in this club."}
            </p>
          ) : (
            <div className={`${ui.tableWrap} mt-6`}>
              <table className={ui.table}>
                <thead className={ui.thead}>
                  <tr>
                    <th className={ui.th}>Name</th>
                    <th className={ui.th}>Email</th>
                    <th className={ui.th}>Phone</th>
                    <th className={ui.th}>Active</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.coaches.map((coach) => (
                    <tr key={coach.id} className={ui.tr}>
                      <td className={ui.td}>
                        <Link
                          href={`/dashboard/coaches/${coach.id}`}
                          className={ui.link}
                        >
                          {coach.firstName} {coach.lastName}
                        </Link>
                      </td>
                      <td className={ui.td}>{coach.email}</td>
                      <td className={ui.td}>{coach.phone || "No phone"}</td>
                      <td className={ui.td}>
                        {coach.active ? "Active" : "Inactive"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!directory.canWrite ? (
            <p className="mt-4 text-sm text-warning">
              {COACH_MANAGEMENT_PREPARED_MESSAGE}
            </p>
          ) : null}
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
