"use client";

import { CalendarDays } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  calendarMonthCells,
  formatPaymentsDateInput,
  isIsoDate,
  parsePaymentsDateInput,
  paymentsDateInputIssue,
  shiftIsoDate,
} from "@/app/dashboard/payments/_lib/date-input";
import {
  PAYMENTS_APPLICATION_LOCALE,
  paymentsCalendarMessages,
  resolvePaymentsApplicationLocale,
  type PaymentsCalendarMessages,
} from "@/app/dashboard/payments/_lib/i18n";

function messageForDate(raw: string, messages: PaymentsCalendarMessages) {
  return paymentsDateInputIssue(raw) === "impossible"
    ? messages.impossibleDate
    : messages.invalidDate;
}

function monthFromIso(isoDate: string): { year: number; monthIndex: number } {
  if (isIsoDate(isoDate)) {
    const [year, month] = isoDate.split("-").map(Number);
    return { year, monthIndex: month - 1 };
  }
  const now = new Date();
  return { year: now.getUTCFullYear(), monthIndex: now.getUTCMonth() };
}

export function PaymentsDateField({
  id,
  name,
  defaultValue = "",
  required = false,
}: {
  id?: string;
  name: string;
  defaultValue?: string;
  required?: boolean;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);
  const pendingFocusDate = useRef<string | null>(null);
  const initialIso = isIsoDate(defaultValue) ? defaultValue : "";
  const [isoDate, setIsoDate] = useState(initialIso);
  const [text, setText] = useState(formatPaymentsDateInput(initialIso));
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [locale] = useState(() =>
    typeof document === "undefined"
      ? PAYMENTS_APPLICATION_LOCALE
      : resolvePaymentsApplicationLocale(document.documentElement.lang)
  );
  const [view, setView] = useState(() => monthFromIso(initialIso));
  const messages = paymentsCalendarMessages(locale);
  const cells = useMemo(
    () => calendarMonthCells(view.year, view.monthIndex),
    [view.monthIndex, view.year]
  );

  useEffect(() => {
    const form = rootRef.current?.closest("form");
    if (!form) return;
    const onReset = () => {
      setIsoDate(initialIso);
      syncHidden(initialIso);
      setText(formatPaymentsDateInput(initialIso));
      setInvalid(false);
      setOpen(false);
      setView(monthFromIso(initialIso));
      inputRef.current?.setCustomValidity("");
    };
    const onSubmit = (event: Event) => {
      const parsed = parsePaymentsDateInput(inputRef.current?.value ?? text);
      const hidden = rootRef.current?.querySelector<HTMLInputElement>(
        `input[type="hidden"][name="${name}"]`
      );
      if (parsed === null || (required && !parsed)) {
        event.preventDefault();
        setInvalid(true);
        setIsoDate("");
        if (hidden) hidden.value = "";
        const nextMessage =
          parsed === null
            ? messageForDate(inputRef.current?.value ?? text, messages)
            : "Enter a date.";
        setErrorMessage(nextMessage);
        inputRef.current?.setCustomValidity(nextMessage);
        inputRef.current?.reportValidity();
        return;
      }
      setIsoDate(parsed);
      if (hidden) hidden.value = parsed;
    };
    form.addEventListener("reset", onReset);
    form.addEventListener("submit", onSubmit);
    return () => {
      form.removeEventListener("reset", onReset);
      form.removeEventListener("submit", onSubmit);
    };
  }, [initialIso, messages, name, required, text]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        inputRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !pendingFocusDate.current) return;
    const nextButton = rootRef.current?.querySelector<HTMLButtonElement>(
      `[data-date="${pendingFocusDate.current}"]`
    );
    if (!nextButton) return;
    nextButton.focus();
    pendingFocusDate.current = null;
  }, [open, view]);

  function syncHidden(nextIso: string) {
    if (hiddenRef.current) hiddenRef.current.value = nextIso;
  }

  function commitText(nextText: string) {
    const parsed = parsePaymentsDateInput(nextText);
    if (parsed === null) {
      const nextMessage = messageForDate(nextText, messages);
      setInvalid(true);
      setErrorMessage(nextMessage);
      setIsoDate("");
      syncHidden("");
      inputRef.current?.setCustomValidity(nextMessage);
      return;
    }
    setInvalid(false);
    setIsoDate(parsed);
    syncHidden(parsed);
    setText(parsed ? formatPaymentsDateInput(parsed) : "");
    inputRef.current?.setCustomValidity("");
    if (parsed) setView(monthFromIso(parsed));
  }

  function selectDate(nextIso: string) {
    setIsoDate(nextIso);
    syncHidden(nextIso);
    setText(formatPaymentsDateInput(nextIso));
    setInvalid(false);
    inputRef.current?.setCustomValidity("");
    setView(monthFromIso(nextIso));
    setOpen(false);
    inputRef.current?.focus();
  }

  function moveMonth(delta: number) {
    setView((current) => {
      const next = new Date(Date.UTC(current.year, current.monthIndex + delta, 1));
      return { year: next.getUTCFullYear(), monthIndex: next.getUTCMonth() };
    });
  }

  return (
    <div ref={rootRef} className="relative mt-2">
      <input ref={hiddenRef} type="hidden" name={name} value={isoDate} readOnly />
      <div className="flex items-stretch gap-2">
        <input
          ref={inputRef}
          id={inputId}
          className="ui-input w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
          value={text}
          inputMode="text"
          autoComplete="off"
          placeholder="DD.MM.YYYY"
          required={required}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${inputId}-error` : undefined}
          onChange={(event) => {
            const nextText = event.target.value;
            const parsed = parsePaymentsDateInput(nextText);
            setText(nextText);
            setInvalid(false);
            inputRef.current?.setCustomValidity("");
            const nextIso = parsed ?? "";
            setIsoDate(nextIso);
            syncHidden(nextIso);
          }}
          onBlur={(event) => commitText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && !open) {
              event.preventDefault();
              setOpen(true);
              setView(monthFromIso(isoDate));
            }
          }}
        />
        <button
          type="button"
          className={`${ui.btnSecondary} shrink-0 px-3 py-3`}
          aria-label={messages.openCalendar}
          aria-expanded={open}
          aria-controls={`${inputId}-calendar`}
          onClick={() => {
            setView(monthFromIso(isoDate));
            setOpen((current) => !current);
          }}
        >
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){var display=document.getElementById(${JSON.stringify(inputId)});var hidden=display&&display.form?display.form.querySelector('input[type="hidden"][name=${JSON.stringify(name)}]'):null;if(!display||!hidden)return;function parse(raw){var value=String(raw||"").trim();if(!value)return "";if(/^\\d{4}-\\d{2}-\\d{2}$/.test(value)){var iso=value.split("-");var d=new Date(Date.UTC(+iso[0],+iso[1]-1,+iso[2]));return d.getUTCFullYear()==+iso[0]&&d.getUTCMonth()==+iso[1]-1&&d.getUTCDate()==+iso[2]?value:"";}var m=value.match(/^(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})$/);if(!m)return "";var next=m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");return parse(next);}function sync(){var raw=String(display.value||"").trim();var parsed=parse(display.value);hidden.value=parsed||!raw?parsed:"";}function guard(event){sync();var raw=String(display.value||"").trim();var parsed=parse(display.value);if((raw&&!parsed)||(display.required&&!parsed))event.preventDefault();}display.addEventListener("input",sync);if(display.form){display.form.addEventListener("submit",guard);}})();`,
        }}
      />
      {invalid ? (
        <p id={`${inputId}-error`} className="mt-2 text-sm text-danger" role="alert">
          {errorMessage || messages.invalidDate}
        </p>
      ) : null}
      {open ? (
        <div
          id={`${inputId}-calendar`}
          role="dialog"
          aria-label={messages.openCalendar}
          className="absolute z-30 mt-2 w-full max-w-full rounded-2xl border border-panel bg-surface-overlay p-3 shadow-panel"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className={`${ui.btnSecondary} px-3 py-2`}
              aria-label={messages.previousMonth}
              onClick={() => moveMonth(-1)}
            >
              ‹
            </button>
            <p className="text-sm font-semibold text-heading">
              {messages.months[view.monthIndex]} {view.year}
            </p>
            <button
              type="button"
              className={`${ui.btnSecondary} px-3 py-2`}
              aria-label={messages.nextMonth}
              onClick={() => moveMonth(1)}
            >
              ›
            </button>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-medium text-content-subtle">
            {messages.weekdays.map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((cell, index) =>
              cell ? (
                <button
                  key={cell}
                  type="button"
                  className={`rounded-xl px-0 py-2 text-sm ${
                    cell === isoDate
                      ? "bg-accent text-white"
                      : "text-heading hover:bg-panel-inset"
                  }`}
                  aria-pressed={cell === isoDate}
                  aria-label={`${Number(cell.slice(8))} ${messages.months[view.monthIndex]} ${view.year}`}
                  onClick={() => selectDate(cell)}
                  onKeyDown={(event) => {
                    const delta =
                      event.key === "ArrowRight"
                        ? 1
                        : event.key === "ArrowLeft"
                          ? -1
                          : event.key === "ArrowDown"
                            ? 7
                            : event.key === "ArrowUp"
                              ? -7
                              : 0;
                    if (!delta) return;
                    event.preventDefault();
                    const next = shiftIsoDate(cell, delta);
                    pendingFocusDate.current = next;
                    setView(monthFromIso(next));
                    const nextButton = rootRef.current?.querySelector<HTMLButtonElement>(
                      `[data-date="${next}"]`
                    );
                    if (nextButton) {
                      nextButton.focus();
                      pendingFocusDate.current = null;
                    }
                  }}
                  data-date={cell}
                >
                  {Number(cell.slice(8))}
                </button>
              ) : (
                <span key={`empty-${index}`} />
              )
            )}
          </div>
          {!required && isoDate ? (
            <button
              type="button"
              className={`${ui.btnSecondary} mt-3 w-full`}
              onClick={() => {
                setIsoDate("");
                syncHidden("");
                setText("");
                setInvalid(false);
                inputRef.current?.setCustomValidity("");
                setOpen(false);
              }}
            >
              {messages.clearDate}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
