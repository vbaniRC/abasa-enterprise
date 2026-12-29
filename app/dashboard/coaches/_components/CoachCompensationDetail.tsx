"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import { ModuleCard } from "@/app/dashboard/_components/ModuleShell";
import { ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachCompensationForm } from "@/app/dashboard/coaches/_components/CoachCompensationForm";
import {
  canEndAgreement,
  formatAgreementRates,
  modelLabel,
  scheduledAgreements,
} from "@/app/dashboard/coaches/_lib/coach-compensation";
import type {
  CompensationAgreementView,
  CompensationAuditView,
} from "@/app/dashboard/coaches/_lib/coach-compensation-actions";
import { coachCompensationMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-i18n";


function statusLabel(status: string, copy: ReturnType<typeof coachCompensationMessages>) {
  if (status === "active") return copy.active;
  if (status === "scheduled") return copy.scheduled;
  if (status === "expired") return copy.expired;
  if (status === "voided") return copy.voided;
  return copy.notConfigured;
}

function periodLabel(agreement: CompensationAgreementView, copy: { openEnded: string }) {
  return `${agreement.effectiveStart} → ${agreement.effectiveEnd ?? copy.openEnded}`;
}

export function CoachCompensationDetail({
  available,
  message,
  coachId,
  coachName,
  today,
  defaultCurrency,
  agreements,
  audit,
}: {
  available: boolean;
  message: string | null;
  coachId?: string;
  coachName?: string;
  today?: string;
  defaultCurrency?: string | null;
  agreements?: CompensationAgreementView[];
  audit?: CompensationAuditView[];
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationMessages("en", staff.key);
  if (!available || !coachId || !today) {
    return (
      <ModuleCard title={copy.configuration}>
        <p className="text-content-muted">{message}</p>
      </ModuleCard>
    );
  }

  const current = agreements?.find((agreement) => agreement.status === "active") ?? null;
  const scheduled = scheduledAgreements(agreements ?? []);

  return (
    <div className="flex flex-col gap-6">
      <ModuleCard title={coachName || copy.configuration}>
        <p className="mb-4 text-sm text-content-muted">{copy.boundaryNote}</p>
        {current ? (
          <p className="text-sm text-content">
            {statusLabel(current.status, copy)} · {modelLabel(current.model)} ·{" "}
            {formatAgreementRates(current)} · {periodLabel(current, copy)}
          </p>
        ) : (
          <p className="text-sm text-content-muted">{copy.notConfiguredHint}</p>
        )}
        {scheduled.map((agreement) => (
          <p key={agreement.id} className="mt-2 text-sm text-content">
            {statusLabel(agreement.status, copy)} · {modelLabel(agreement.model)} ·{" "}
            {formatAgreementRates(agreement)} · {periodLabel(agreement, copy)}
          </p>
        ))}
      </ModuleCard>

      <ModuleCard title={copy.configuration}>
        <CoachCompensationForm
          coachId={coachId}
          today={today}
          defaultCurrency={defaultCurrency ?? null}
          activeAgreementId={canEndAgreement(current) ? current?.id ?? null : null}
          scheduledAgreements={scheduled.map((agreement) => ({
            id: agreement.id,
            effectiveStart: agreement.effectiveStart,
          }))}
        />
      </ModuleCard>

      <ModuleCard title={copy.history}>
        <p className="mb-4 text-sm text-content-muted">{copy.historyHint}</p>
        {!agreements || agreements.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noHistory}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.model}</th>
                  <th className={ui.th}>{copy.rates}</th>
                  <th className={ui.th}>{copy.currency}</th>
                  <th className={ui.th}>{copy.period}</th>
                  <th className={ui.th}>{copy.status}</th>
                  <th className={ui.th}>{copy.changedAt}</th>
                  <th className={ui.th}>{copy.actor}</th>
                </tr>
              </thead>
              <tbody>
                {agreements.map((agreement) => (
                  <tr key={agreement.id} className={ui.tr}>
                    <td className={ui.td}>{modelLabel(agreement.model)}</td>
                    <td className={ui.td}>{formatAgreementRates(agreement)}</td>
                    <td className={ui.td}>{agreement.currency}</td>
                    <td className={ui.td}>{periodLabel(agreement, copy)}</td>
                    <td className={ui.td}>{statusLabel(agreement.status, copy)}</td>
                    <td className={ui.td}>{agreement.updatedAt || agreement.createdAt}</td>
                    <td className={ui.td}>{agreement.updatedBy || agreement.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModuleCard>

      <ModuleCard title={copy.audit}>
        {!audit || audit.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noAudit}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.changedAt}</th>
                  <th className={ui.th}>{copy.action}</th>
                  <th className={ui.th}>{copy.actor}</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry) => (
                  <tr key={entry.id} className={ui.tr}>
                    <td className={ui.td}>{entry.createdAt}</td>
                    <td className={ui.td}>{entry.action}</td>
                    <td className={ui.td}>{entry.actorId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModuleCard>
    </div>
  );
}
