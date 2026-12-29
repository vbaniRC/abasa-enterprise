"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import { useMemo, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { CoachReportCoachOption } from "@/app/dashboard/coaches/_lib/coach-reports-actions";
import {
  coachReportMessages,
  type CoachReportMessages,
} from "@/app/dashboard/coaches/_lib/coach-reports-i18n";
import {
  COACH_REPORT_KINDS,
  type CoachReportKind,
} from "@/app/dashboard/coaches/_lib/coach-reports";

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function reportLabel(kind: CoachReportKind, copy: CoachReportMessages) {
  if (kind === "individual-work-hours") return copy.individualWorkHours;
  if (kind === "monthly-work-hours") return copy.monthlyWorkHours;
  if (kind === "compensation-preview") return copy.compensationPreview;
  if (kind === "approved-compensation") return copy.approvedCompensation;
  return copy.compensationHistory;
}

export function CoachReportsPanel(props: {
  timeZone: string;
  year: number;
  month: number;
  coaches: CoachReportCoachOption[];
  initialReport?: string;
  initialCoach?: string;
  initialStatus?: string;
  initialCompensationStatus?: string;
}) {
  const staff = useCoachTerminology();
  const copy = coachReportMessages("en", staff.key);
  const [report, setReport] = useState<CoachReportKind>(
    COACH_REPORT_KINDS.includes(props.initialReport as CoachReportKind)
      ? (props.initialReport as CoachReportKind)
      : "monthly-work-hours"
  );
  const [year, setYear] = useState(String(props.year));
  const [month, setMonth] = useState(String(props.month));
  const [coach, setCoach] = useState(() => {
    const initial = props.initialCoach || "all";
    if (
      props.initialReport === "individual-work-hours" &&
      (initial === "all" || !initial)
    ) {
      return props.coaches[0]?.id || "";
    }
    return initial;
  });
  const [status, setStatus] = useState(props.initialStatus || "all");
  const [compensationStatus, setCompensationStatus] = useState(
    props.initialCompensationStatus || "all"
  );
  const [busy, setBusy] = useState<"pdf" | "xlsx" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const needsCoach = report === "individual-work-hours";
  const workReport =
    report === "individual-work-hours" || report === "monthly-work-hours";
  const compensationReport =
    report === "approved-compensation" || report === "compensation-history";

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set("report", report);
    params.set("year", year);
    params.set("month", month);
    params.set("coach", needsCoach ? coach : coach || "all");
    params.set("status", status);
    params.set("compensationStatus", compensationStatus);
    return params;
  }, [report, year, month, coach, status, compensationStatus, needsCoach]);

  async function download(format: "pdf" | "xlsx") {
    if (busy) return;
    if (needsCoach && (coach === "all" || !coach)) {
      setMessage(copy.chooseCoach);
      return;
    }
    setBusy(format);
    setMessage(null);
    try {
      const params = new URLSearchParams(query);
      params.set("format", format);
      const response = await fetch(`/dashboard/coaches/reports/export?${params.toString()}`, {
        cache: "no-store",
        redirect: "manual",
      });
      const contentType = response.headers.get("Content-Type") || "";
      const expectedType =
        format === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "application/pdf";
      if (
        response.type === "opaqueredirect" ||
        response.redirected ||
        response.status === 401 ||
        response.status === 0
      ) {
        setMessage(copy.exportSessionExpired);
        return;
      }
      if (!response.ok || !contentType.includes(expectedType)) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        setMessage(payload?.error || copy.exportFailed);
        return;
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `ABASA_Report.${format}`;
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(href);
      setMessage(copy.exportReady);
    } catch {
      setMessage(copy.exportFailed);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-content-muted">
        {copy.timeZone}: {props.timeZone}
      </p>
      <form
        className="grid gap-4 md:grid-cols-3"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className={ui.label}>
          {copy.reportType}
          <select
            className={ui.input}
            value={report}
            onChange={(event) => {
              const next = event.target.value as CoachReportKind;
              setReport(next);
              if (next === "individual-work-hours" && (coach === "all" || !coach)) {
                setCoach(props.coaches[0]?.id || "");
              }
            }}
          >
            {COACH_REPORT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {reportLabel(kind, copy)}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.label}>
          {copy.month}
          <select className={ui.input} value={month} onChange={(event) => setMonth(event.target.value)}>
            {MONTHS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.label}>
          {copy.year}
          <input
            className={ui.input}
            inputMode="numeric"
            value={year}
            onChange={(event) => setYear(event.target.value)}
          />
        </label>
        <label className={ui.label}>
          {copy.coach}
          <select className={ui.input} value={coach} onChange={(event) => setCoach(event.target.value)}>
            {needsCoach ? null : <option value="all">{copy.allCoaches}</option>}
            {props.coaches.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {workReport ? (
          <label className={ui.label}>
            {copy.workStatus}
            <select className={ui.input} value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">{copy.allStatuses}</option>
              <option value="approved">{copy.approved}</option>
              <option value="submitted">{copy.submitted}</option>
              <option value="rejected">{copy.rejected}</option>
            </select>
          </label>
        ) : null}
        {compensationReport ? (
          <label className={ui.label}>
            {copy.compensationStatus}
            <select
              className={ui.input}
              value={compensationStatus}
              onChange={(event) => setCompensationStatus(event.target.value)}
            >
              <option value="all">{copy.allStatuses}</option>
              <option value="approved">{copy.approved}</option>
              <option value="superseded">{copy.superseded}</option>
              <option value="rejected">{copy.rejected}</option>
              <option value="draft">{copy.draft}</option>
            </select>
          </label>
        ) : null}
      </form>
      {report === "compensation-preview" ? (
        <p className="text-sm font-semibold text-heading">{copy.previewBanner}</p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={busy !== null}
          onClick={() => download("pdf")}
        >
          {busy === "pdf" ? copy.exporting : copy.exportPdf}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          disabled={busy !== null}
          onClick={() => download("xlsx")}
        >
          {busy === "xlsx" ? copy.exporting : copy.exportExcel}
        </button>
      </div>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </div>
  );
}
