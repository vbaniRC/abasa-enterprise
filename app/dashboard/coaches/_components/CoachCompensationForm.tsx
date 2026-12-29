"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  COMPENSATION_MODELS,
  type CompensationModel,
} from "@/app/dashboard/coaches/_lib/coach-compensation";
import {
  createCompensationAgreementAction,
  endCompensationAgreementAction,
  voidCompensationAgreementAction,
} from "@/app/dashboard/coaches/_lib/coach-compensation-actions";
import { coachCompensationMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-i18n";


function modelLabel(model: CompensationModel) {
  if (model === "fixed_monthly") return "Fixed monthly";
  if (model === "hourly") return "Hourly";
  if (model === "per_training") return "Per training";
  return "Combined";
}

export function CoachCompensationForm({
  coachId,
  today,
  defaultCurrency,
  activeAgreementId,
  scheduledAgreements,
}: {
  coachId: string;
  today: string;
  defaultCurrency: string | null;
  activeAgreementId: string | null;
  scheduledAgreements: Array<{ id: string; effectiveStart: string }>;
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationMessages("en", staff.key);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [model, setModel] = useState<CompensationModel>("fixed_monthly");
  const [useMonthly, setUseMonthly] = useState(true);
  const [useHourly, setUseHourly] = useState(true);
  const [usePerTraining, setUsePerTraining] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<"success" | "danger">("danger");

  const showMonthly = model === "fixed_monthly" || (model === "combined" && useMonthly);
  const showHourly = model === "hourly" || (model === "combined" && useHourly);
  const showPerTraining =
    model === "per_training" || (model === "combined" && usePerTraining);

  const currencyDefault = useMemo(() => defaultCurrency ?? "", [defaultCurrency]);

  function submitCreate(formData: FormData) {
    if (!window.confirm(copy.confirmCreate)) {
      return;
    }
    startTransition(async () => {
      const result = await createCompensationAgreementAction(formData);
      setTone(result.ok ? "success" : "danger");
      setMessage(result.message);
      if (result.ok) {
        router.refresh();
      }
    });
  }

  function submitEnd(formData: FormData) {
    if (!window.confirm(copy.confirmEnd)) {
      return;
    }
    startTransition(async () => {
      const result = await endCompensationAgreementAction(formData);
      setTone(result.ok ? "success" : "danger");
      setMessage(result.message);
      if (result.ok) {
        router.refresh();
      }
    });
  }

  function submitVoid(formData: FormData) {
    if (!window.confirm(copy.confirmVoid)) {
      return;
    }
    startTransition(async () => {
      const result = await voidCompensationAgreementAction(formData);
      setTone(result.ok ? "success" : "danger");
      setMessage(result.message);
      if (result.ok) {
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {message ? <ModuleAlert tone={tone}>{message}</ModuleAlert> : null}

      <form action={submitCreate} className="grid gap-4 md:grid-cols-2">
        <input type="hidden" name="coachId" value={coachId} />
        <label className={ui.label}>
          {copy.model}
          <select
            name="model"
            className={ui.input}
            value={model}
            onChange={(event) => setModel(event.target.value as CompensationModel)}
          >
            {COMPENSATION_MODELS.map((value) => (
              <option key={value} value={value}>
                {modelLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.label}>
          {copy.currency}
          <input
            name="currency"
            className={ui.input}
            defaultValue={currencyDefault}
            maxLength={3}
            autoComplete="off"
            required
          />
        </label>

        {model === "combined" ? (
          <fieldset className="md:col-span-2 rounded-2xl border border-panel px-4 py-4">
            <legend className="px-1 text-sm font-medium text-content-muted">
              {copy.combinedComponents}
            </legend>
            <div className="mt-2 flex flex-col gap-2 text-sm text-content">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="useMonthly"
                  checked={useMonthly}
                  onChange={(event) => setUseMonthly(event.target.checked)}
                />
                {copy.useMonthly}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="useHourly"
                  checked={useHourly}
                  onChange={(event) => setUseHourly(event.target.checked)}
                />
                {copy.useHourly}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="usePerTraining"
                  checked={usePerTraining}
                  onChange={(event) => setUsePerTraining(event.target.checked)}
                />
                {copy.usePerTraining}
              </label>
            </div>
            <p className="mt-3 text-sm text-content-muted">{copy.combinedNote}</p>
          </fieldset>
        ) : null}

        {showMonthly ? (
          <label className={ui.label}>
            {copy.monthlyAmount}
            <input
              name="monthlyAmount"
              className={ui.input}
              inputMode="decimal"
              required
            />
          </label>
        ) : null}
        {showHourly ? (
          <label className={ui.label}>
            {copy.hourlyRate}
            <input
              name="hourlyRate"
              className={ui.input}
              inputMode="decimal"
              required
            />
          </label>
        ) : null}
        {showPerTraining ? (
          <label className={ui.label}>
            {copy.perTrainingRate}
            <input
              name="perTrainingRate"
              className={ui.input}
              inputMode="decimal"
              required
            />
          </label>
        ) : null}

        <label className={ui.label}>
          {copy.effectiveStart}
          <input
            type="date"
            name="effectiveStart"
            className={ui.input}
            defaultValue={today}
            required
          />
        </label>
        <label className={ui.label}>
          {copy.optionalEnd}
          <input type="date" name="effectiveEnd" className={ui.input} />
        </label>
        <label className={`${ui.label} md:col-span-2`}>
          {copy.adminNote}
          <textarea name="adminNote" className={ui.input} maxLength={500} rows={3} />
        </label>
        {model === "per_training" || (model === "combined" && usePerTraining) ? (
          <p className="md:col-span-2 text-sm text-content-muted">{copy.perTrainingNote}</p>
        ) : null}
        <div className="md:col-span-2">
          <button type="submit" className={ui.btnPrimary} disabled={pending}>
            {copy.save}
          </button>
        </div>
      </form>

      {activeAgreementId ? (
        <form action={submitEnd} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="coachId" value={coachId} />
          <input type="hidden" name="agreementId" value={activeAgreementId} />
          <label className={ui.label}>
            {copy.effectiveEnd}
            <input
              type="date"
              name="effectiveEnd"
              className={ui.input}
              defaultValue={today}
              required
            />
          </label>
          <div className="flex items-end">
            <button type="submit" className={ui.btnSecondary} disabled={pending}>
              {copy.endAgreement}
            </button>
          </div>
        </form>
      ) : null}

      {scheduledAgreements.map((agreement) => (
        <form key={agreement.id} action={submitVoid}>
          <input type="hidden" name="coachId" value={coachId} />
          <input type="hidden" name="agreementId" value={agreement.id} />
          <button type="submit" className={ui.btnDanger} disabled={pending}>
            {copy.voidScheduled} · {agreement.effectiveStart}
          </button>
        </form>
      ))}
    </div>
  );
}
