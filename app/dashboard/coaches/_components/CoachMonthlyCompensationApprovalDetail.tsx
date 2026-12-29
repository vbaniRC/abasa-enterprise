"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { formatMinorAmount, modelLabel } from "@/app/dashboard/coaches/_lib/coach-compensation";
import {
  compensationApprovalDetailHref,
  compensationApprovalHref,
} from "@/app/dashboard/coaches/_lib/coach-compensation-approval";
import {
  approveCompensationDraftAction,
  rejectCompensationDraftAction,
  requestCompensationCorrectionAction,
  type CompensationApprovalDetailWorkspace,
} from "@/app/dashboard/coaches/_lib/coach-compensation-approval-actions";
import { coachCompensationApprovalMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-approval-i18n";


function amountLabel(minor: number | null, currency: string) {
  if (minor === null) return "—";
  return formatMinorAmount(minor, currency);
}

export function CoachMonthlyCompensationApprovalDetail({
  workspace,
}: {
  workspace: CompensationApprovalDetailWorkspace;
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationApprovalMessages("en", staff.key);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const detail = workspace.detail;

  if (!workspace.available || !detail) {
    return (
      <ModuleCard title={copy.title}>
        <p className="text-content-muted">{workspace.message}</p>
      </ModuleCard>
    );
  }

  const snapshot = detail.snapshot;

  function run(action: () => Promise<{ ok: boolean; message: string; recordId?: string }>) {
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      setMessage(result.message);
      if (result.ok && result.recordId && result.recordId !== detail.id) {
        router.push(compensationApprovalDetailHref(result.recordId, workspace.filters));
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">
        <Link href={compensationApprovalHref(workspace.filters)} className={ui.link}>
          {copy.back}
        </Link>
      </p>

      <ModuleCard title={detail.coachName}>
        <p className="text-sm text-content-muted">{copy.boundaryNote}</p>
        {detail.stale ? <p className="mt-3 text-sm">{copy.stale}</p> : null}
        {detail.selfApprovalBlocked && detail.status === "draft" ? (
          <p className="mt-3 text-sm">
            Independent approval is required. A manager cannot approve their own compensation.
          </p>
        ) : null}
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-content-muted">{copy.status}</dt>
            <dd>{detail.status}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">{copy.model}</dt>
            <dd>{modelLabel(detail.model)}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">Total</dt>
            <dd>{formatMinorAmount(detail.totalMinor, detail.currency)}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">{copy.snapshotTime}</dt>
            <dd>{snapshot.calculatedAt}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">{copy.rounding}</dt>
            <dd>{snapshot.roundingPolicy}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">Version</dt>
            <dd>{detail.version}</dd>
          </div>
        </dl>
      </ModuleCard>

      <ModuleCard title={copy.breakdown}>
        <p className="text-sm">Fixed: {amountLabel(detail.fixedMinor, detail.currency)}</p>
        <p className="text-sm">Hourly: {amountLabel(detail.hourlyMinor, detail.currency)}</p>
        <p className="text-sm">Per training: {amountLabel(detail.perTrainingMinor, detail.currency)}</p>
        <h3 className="mt-4 text-sm font-semibold">{copy.agreements}</h3>
        <ul className="mt-2 text-sm">
          {snapshot.agreements.map((agreement) => (
            <li key={agreement.id}>
              {agreement.id} · {agreement.effectiveStart} – {agreement.effectiveEnd ?? "open"} ·{" "}
              {agreement.currency}
            </li>
          ))}
        </ul>
        <h3 className="mt-4 text-sm font-semibold">{copy.rates}</h3>
        <ul className="mt-2 text-sm">
          {snapshot.hourlySegments.map((segment) => (
            <li key={`${segment.agreementId}-${segment.rateMinor}`}>
              Hourly {segment.agreementId}: {segment.approvedMinutes} min at{" "}
              {formatMinorAmount(segment.rateMinor, segment.currency)}
            </li>
          ))}
          {snapshot.trainingUnits.map((unit) => (
            <li key={unit.sessionId}>
              Session {unit.sessionLabel ?? unit.sessionId}:{" "}
              {formatMinorAmount(unit.rateMinor, unit.currency)}
            </li>
          ))}
        </ul>
        <h3 className="mt-4 text-sm font-semibold">{copy.approvedRecords}</h3>
        <ul className="mt-2 text-sm">
          {snapshot.usedRecords.map((record) => (
            <li key={record.id}>
              {record.id} · {record.reportingDate} · {record.durationMinutes} min
            </li>
          ))}
        </ul>
        <h3 className="mt-4 text-sm font-semibold">{copy.sessions}</h3>
        <p className="text-sm">{snapshot.eligibleSessionIds.join(", ") || "—"}</p>
      </ModuleCard>

      <ModuleCard title={copy.approvalInfo}>
        <p className="text-sm">
          {detail.approvedAt ? `${detail.approvedAt} · ${detail.approvedBy}` : "—"}
        </p>
        <h3 className="mt-4 text-sm font-semibold">{copy.rejectionInfo}</h3>
        <p className="text-sm">
          {detail.rejectedAt
            ? `${detail.rejectedAt} · ${detail.rejectionReason ?? ""}`
            : "—"}
        </p>
        {detail.correctionReason ? (
          <p className="mt-3 text-sm">Correction reason: {detail.correctionReason}</p>
        ) : null}
      </ModuleCard>

      {detail.status === "draft" || detail.status === "approved" ? (
        <ModuleCard title={copy.action}>
          <label className={ui.label}>
            {detail.status === "draft" ? copy.rejectionReason : copy.correctionReason}
            <input
              className={ui.input}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-3">
            {detail.status === "draft" ? (
              <>
                <button
                  type="button"
                  className={ui.btnPrimary}
                  disabled={pending || detail.stale || detail.selfApprovalBlocked}
                  onClick={() => {
                    if (!window.confirm(copy.confirmApprove)) return;
                    run(() => approveCompensationDraftAction(detail.id));
                  }}
                >
                  {copy.approve}
                </button>
                <button
                  type="button"
                  className={ui.btnDanger}
                  disabled={pending}
                  onClick={() => {
                    if (!window.confirm(copy.confirmReject)) return;
                    run(() =>
                      rejectCompensationDraftAction({ recordId: detail.id, reason })
                    );
                  }}
                >
                  {copy.reject}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(copy.confirmCorrection)) return;
                  run(() =>
                    requestCompensationCorrectionAction({
                      recordId: detail.id,
                      reason,
                      confirmed: true,
                    })
                  );
                }}
              >
                {copy.requestCorrection}
              </button>
            )}
          </div>
        </ModuleCard>
      ) : null}

      <ModuleCard title={copy.correctionHistory}>
        <ul className="text-sm">
          {detail.history.map((item) => (
            <li key={item.id}>
              <Link href={compensationApprovalDetailHref(item.id, workspace.filters)} className={ui.link}>
                Version {item.version}
              </Link>{" "}
              · {item.status} · {formatMinorAmount(item.totalMinor, item.currency || detail.currency)}
            </li>
          ))}
        </ul>
      </ModuleCard>

      <ModuleCard title={copy.auditHistory}>
        <ul className="text-sm">
          {detail.audit.map((item) => (
            <li key={item.id}>
              {item.createdAt} · {item.action}
              {item.reason ? ` · ${item.reason}` : ""}
            </li>
          ))}
        </ul>
      </ModuleCard>
    </div>
  );
}
