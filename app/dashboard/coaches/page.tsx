"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";

type CoachListRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  active: boolean;
  cijena_po_satu: number | null;
  created_at: string | null;
  club_id: string;
};

const COACH_LIST_SELECT =
  "id, first_name, last_name, email, phone, active, cijena_po_satu, created_at, club_id";

export default function CoachesPage() {
  const supabase = useMemo(() => createClient(), []);
  const [coaches, setCoaches] = useState<CoachListRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      setLoading(true);
      setLoadError(null);

      const { data, error } = await supabase
        .from("coaches")
        .select(COACH_LIST_SELECT)
        .order("created_at", { ascending: false });

      if (cancelled) {
        return;
      }

      if (error) {
        setCoaches([]);
        setLoadError("Unable to load coaches. Please try again.");
        setLoading(false);
        return;
      }

      setCoaches((data as CoachListRow[] | null) ?? []);
      setLoading(false);
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [supabase, reloadToken]);

  const filtered = coaches.filter((c) => {
    const full = `${c.first_name} ${c.last_name}`.toLowerCase();
    return full.includes(search.toLowerCase());
  });

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Coaches"
      description="Search and manage coaching staff records."
      action={
        <Link href="/coaches/add" className={ui.btnPrimary}>
          Add Coach
        </Link>
      }
    >
      <ModuleCard>
        {loadError ? (
          <div className="mb-6">
            <ModuleAlert tone="danger">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p>{loadError}</p>
                <button
                  type="button"
                  className={ui.btnSecondary}
                  onClick={() => setReloadToken((token) => token + 1)}
                >
                  Retry
                </button>
              </div>
            </ModuleAlert>
          </div>
        ) : null}

        <input
          type="text"
          placeholder="Search coaches..."
          className={ui.input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={loading || Boolean(loadError)}
        />

        <div className={`mt-6 ${ui.tableWrap}`}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>Name</th>
                <th className={ui.th}>Email</th>
                <th className={ui.th}>Phone</th>
                <th className={ui.th}>Hourly Rate</th>
                <th className={ui.th}>Active</th>
                <th className={ui.th}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td
                    className={`${ui.td} text-center text-content-subtle`}
                    colSpan={6}
                  >
                    Loading coaches...
                  </td>
                </tr>
              ) : null}

              {!loading && loadError ? (
                <tr>
                  <td
                    className={`${ui.td} text-center text-content-subtle`}
                    colSpan={6}
                  >
                    Coach records could not be loaded.
                  </td>
                </tr>
              ) : null}

              {!loading && !loadError
                ? filtered.map((c) => (
                    <tr key={c.id} className={ui.tr}>
                      <td className={ui.td}>
                        {c.first_name} {c.last_name}
                      </td>
                      <td className={ui.td}>{c.email}</td>
                      <td className={ui.td}>{c.phone}</td>
                      <td className={ui.td}>{c.cijena_po_satu || "—"}</td>
                      <td className={ui.td}>
                        <span
                          className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${
                            c.active
                              ? "border-success/25 bg-success/10 text-success"
                              : "border-panel bg-panel-inset text-content-muted"
                          }`}
                        >
                          {c.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className={ui.td}>
                        <Link href={`/coaches/${c.id}`} className={ui.link}>
                          Edit
                        </Link>
                      </td>
                    </tr>
                  ))
                : null}

              {!loading && !loadError && filtered.length === 0 ? (
                <tr>
                  <td
                    className={`${ui.td} text-center text-content-subtle`}
                    colSpan={6}
                  >
                    No coaches found.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </ModuleCard>
    </ModuleShell>
  );
}
