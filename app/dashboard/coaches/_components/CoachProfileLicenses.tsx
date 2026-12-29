import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  listCoachLicenses,
  type CoachLicenseRow,
} from "@/app/dashboard/coaches/_lib/coach-licenses-actions";
import { licenseStatusLabel } from "@/app/dashboard/coaches/_lib/coach-licenses";
import { coachLicenseMessages } from "@/app/dashboard/coaches/_lib/coach-licenses-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";

async function listAllCoachLicenses(coachId: string, archived: "current" | "archived") {
  const first = await listCoachLicenses({ coachId, archived, page: "1", pageSize: 100 });
  if (!first.available || first.pageCount <= 1) {
    return first;
  }
  const rows = [...first.rows];
  for (let page = 2; page <= first.pageCount; page += 1) {
    const next = await listCoachLicenses({
      coachId,
      archived,
      page: String(page),
      pageSize: 100,
    });
    rows.push(...next.rows);
  }
  return { ...first, rows };
}

export async function CoachProfileLicenses({ coachId }: { coachId: string }) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachLicenseMessages("en", terminology);
  const current = await listAllCoachLicenses(coachId, "current");
  const history = await listAllCoachLicenses(coachId, "archived");

  if (!current.available) {
    return (
      <ModuleCard title={copy.title}>
        <p className="text-sm text-content-muted">{current.message}</p>
      </ModuleCard>
    );
  }

  const expiring = current.rows.filter((row) => row.status === "expiring_soon");
  const expired = current.rows.filter((row) => row.status === "expired");
  const documents = [...current.rows, ...history.rows].flatMap((row) =>
    row.documents.map((document) => ({
      licenseId: row.id,
      licenseName: row.name,
      filename: document.originalFilename,
      documentId: document.id,
    }))
  );

  return (
    <ModuleCard title={copy.title}>
      <p className="mb-3 text-sm">
        <Link href={`/dashboard/coaches/licenses?coach=${coachId}`} className={ui.link}>
          Open license overview
        </Link>
      </p>
      <LicenseGroup title="Current licenses" rows={current.rows} />
      <LicenseGroup title="Expiring licenses" rows={expiring} />
      <LicenseGroup title="Expired licenses" rows={expired} />
      <LicenseGroup title="Historical licenses" rows={history.rows} />
      <div className="mt-4">
        <h3 className="text-sm font-semibold text-content">Attached documents</h3>
        {documents.length === 0 ? (
          <p className="mt-1 text-sm text-content-muted">None.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {documents.map((document) => (
              <li key={document.documentId}>
                <Link
                  href={`/dashboard/coaches/licenses/${document.licenseId}`}
                  className={ui.link}
                >
                  {document.filename}
                </Link>
                {" · "}
                {document.licenseName}
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModuleCard>
  );
}

function LicenseGroup({
  title,
  rows,
}: {
  title: string;
  rows: CoachLicenseRow[];
}) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-content">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-content-muted">None.</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {rows.map((row) => (
            <li key={`${title}-${row.id}`}>
              <Link href={`/dashboard/coaches/licenses/${row.id}`} className={ui.link}>
                {row.name}
              </Link>
              {" · "}
              {licenseStatusLabel(row.status)}
              {row.expirationDate ? ` · ${row.expirationDate}` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
