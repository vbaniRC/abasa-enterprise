"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  approveCoachWorkRecordAction,
  rejectCoachWorkRecordAction,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import type { CoachWorkWorkspace } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import {
  canApproveWorkRecord,
  formatDurationMinutes,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";

const copy = coachWorkHoursMessages();

export function CoachWorkReviewPanel({
  workspace,
}: {
  workspace: CoachWorkWorkspace;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  function refresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  if (!workspace.available) {
    return <ModuleAlert>{workspace.message ?? copy.schemaUnavailable}</ModuleAlert>;
  }

  if (workspace.records.length === 0) {
    return (
      <p className="rounded-2xl border border-panel bg-panel-inset px-4 py-5 text-sm text-content-subtle">
        {copy.emptyReview}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <div className="space-y-3 md:hidden">
        {workspace.records.map((record) => {
          const canApprove = canApproveWorkRecord({
            status: record.status,
            submittedBy: record.submitted_by,
            actorId: workspace.actorId,
            isManager: true,
          });
          return (
            <div
              key={record.id}
              className="rounded-2xl border border-panel bg-panel-inset p-4"
            >
              <p className="font-medium text-heading">
                {record.coachName ?? copy.coach}
              </p>
              <p className="mt-1 text-sm text-content-muted">
                {formatIsoDateDisplay(record.work_date)}
                {" · "}
                {formatDurationMinutes(record.duration_minutes)}
              </p>
              <p className="mt-1 text-sm text-content">
                {record.sessionLabel ?? record.description ?? "—"}
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  className={ui.btnPrimary}
                  disabled={busy || pending || !canApprove}
                  onClick={async () => {
                    if (busy || !window.confirm(copy.confirmApprove)) {
                      return;
                    }
                    setBusy(true);
                    try {
                      const result = await approveCoachWorkRecordAction(record.id);
                      if (!result.ok) {
                        setError(result.message ?? "Work could not be approved.");
                        return;
                      }
                      setError(null);
                      refresh();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {copy.approve}
                </button>
                <button
                  type="button"
                  className={ui.btnDanger}
                  disabled={busy || pending}
                  onClick={() => {
                    setRejectingId(record.id);
                    setReason("");
                    setError(null);
                  }}
                >
                  {copy.reject}
                </button>
              </div>
              {!canApprove ? (
                <p className="mt-2 text-xs text-content-muted">
                  {copy.selfApprovalBlocked}
                </p>
              ) : null}
              {rejectingId === record.id ? (
                <div className="mt-3 space-y-2">
                  <label className={ui.label}>
                    {copy.rejectionReason}
                    <input
                      className={ui.input}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className={ui.btnDanger}
                    disabled={busy || pending}
                    onClick={async () => {
                      if (busy) {
                        return;
                      }
                      setBusy(true);
                      try {
                        const result = await rejectCoachWorkRecordAction(
                          record.id,
                          reason
                        );
                        if (!result.ok) {
                          setError(result.message ?? "Work could not be rejected.");
                          return;
                        }
                        setRejectingId(null);
                        refresh();
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {copy.reject}
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className={`${ui.tableWrap} hidden md:block`}>
        <table className={ui.table}>
          <thead className={ui.thead}>
            <tr>
              <th className={ui.th}>{copy.coach}</th>
              <th className={ui.th}>{copy.date}</th>
              <th className={ui.th}>{copy.sessionOrDescription}</th>
              <th className={ui.th}>{copy.duration}</th>
              <th className={ui.th}></th>
            </tr>
          </thead>
          <tbody>
            {workspace.records.map((record) => {
              const canApprove = canApproveWorkRecord({
                status: record.status,
                submittedBy: record.submitted_by,
                actorId: workspace.actorId,
                isManager: true,
              });
              return (
                <tr key={record.id} className={ui.tr}>
                  <td className={ui.td}>{record.coachName ?? copy.coach}</td>
                  <td className={ui.td}>{formatIsoDateDisplay(record.work_date)}</td>
                  <td className={ui.td}>
                    {record.sessionLabel ?? record.description ?? "—"}
                  </td>
                  <td className={ui.td}>
                    {formatDurationMinutes(record.duration_minutes)}
                  </td>
                  <td className={ui.td}>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        className={ui.btnPrimary}
                        disabled={busy || pending || !canApprove}
                        title={
                          canApprove ? copy.approve : copy.selfApprovalBlocked
                        }
                        onClick={async () => {
                          if (busy || !window.confirm(copy.confirmApprove)) {
                            return;
                          }
                          setBusy(true);
                          try {
                            const result = await approveCoachWorkRecordAction(
                              record.id
                            );
                            if (!result.ok) {
                              setError(result.message ?? "Work could not be approved.");
                              return;
                            }
                            setError(null);
                            refresh();
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {copy.approve}
                      </button>
                      <button
                        type="button"
                        className={ui.btnDanger}
                        disabled={busy || pending}
                        onClick={() => {
                          setRejectingId(record.id);
                          setReason("");
                          setError(null);
                        }}
                      >
                        {copy.reject}
                      </button>
                    </div>
                    {!canApprove ? (
                      <p className="mt-2 text-xs text-content-muted">
                        {copy.selfApprovalBlocked}
                      </p>
                    ) : null}
                    {rejectingId === record.id ? (
                      <div className="mt-3 space-y-2">
                        <label className={ui.label}>
                          {copy.rejectionReason}
                          <input
                            className={ui.input}
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                          />
                        </label>
                        <button
                          type="button"
                          className={ui.btnDanger}
                          disabled={busy || pending}
                          onClick={async () => {
                            if (busy) {
                              return;
                            }
                            setBusy(true);
                            try {
                              const result = await rejectCoachWorkRecordAction(
                                record.id,
                                reason
                              );
                              if (!result.ok) {
                                setError(result.message ?? "Work could not be rejected.");
                                return;
                              }
                              setRejectingId(null);
                              refresh();
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {copy.reject}
                        </button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
