"use client";

import { useId, useMemo, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { FinancialIndicator } from "@/app/dashboard/payments/_components/payments-ui";
import { bpsToPercentString, formatMoney } from "@/app/dashboard/payments/_lib/money";
import { vatCalculatorMessages } from "@/app/dashboard/payments/_lib/vat-calculator-i18n";
import {
  defaultVatCalculatorFee,
  simulateVatCalculator,
  VAT_CALCULATOR_DEFAULTS,
  type VatCalculatorDiscountKind,
} from "@/app/dashboard/payments/_lib/vat-calculator";
import { VAT_TREATMENTS, type VatTreatment } from "@/app/dashboard/payments/_lib/vat";

type CalculatorState = {
  fee: string;
  treatment: VatTreatment;
  rate: string;
  priceIncludesVat: boolean;
  discountKind: VatCalculatorDiscountKind;
  discountValue: string;
};

function defaultState(currency: string): CalculatorState {
  return {
    fee: defaultVatCalculatorFee(currency),
    treatment: VAT_CALCULATOR_DEFAULTS.treatment,
    rate: VAT_CALCULATOR_DEFAULTS.rate,
    priceIncludesVat: VAT_CALCULATOR_DEFAULTS.priceIncludesVat,
    discountKind: VAT_CALCULATOR_DEFAULTS.discountKind,
    discountValue: VAT_CALCULATOR_DEFAULTS.discountValue,
  };
}

export function VatCalculator({
  currency,
  locale,
}: {
  currency: string;
  locale: string;
}) {
  const messages = vatCalculatorMessages(locale);
  const ids = {
    fee: useId(),
    treatment: useId(),
    rate: useId(),
    includesVat: useId(),
    discountKind: useId(),
    discountValue: useId(),
    results: useId(),
  };
  const [trackedCurrency, setTrackedCurrency] = useState(currency);
  const [state, setState] = useState<CalculatorState>(() => defaultState(currency));
  if (currency !== trackedCurrency) {
    setTrackedCurrency(currency);
    setState(defaultState(currency));
  }
  const result = useMemo(
    () =>
      simulateVatCalculator({
        ...state,
        currency,
      }),
    [state, currency]
  );

  const money = (minor: number) => formatMoney(minor, currency, locale);
  const rateApplies = state.treatment === "VAT_APPLICABLE";
  const errors = result.ok === false ? result.errors : [];
  const feeInvalid = errors.includes("invalid_fee") || errors.includes("negative_fee");
  const rateInvalid = errors.includes("invalid_rate");
  const discountInvalid =
    errors.includes("invalid_discount") || errors.includes("negative_discount");
  const formatRate = (bps: number) => {
    const value = bpsToPercentString(bps);
    return locale.toLowerCase().startsWith("hr")
      ? `${value.replace(".", ",")}%`
      : `${value}%`;
  };

  return (
    <div className="space-y-6" data-vat-calculator="simulation">
      <div className="rounded-2xl border border-panel bg-panel-inset px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent-strong">
          {messages.simulationLabel}
        </p>
        <p className="mt-2 text-sm leading-6 text-content">
          {messages.simulationExplanation}
        </p>
        <p className="mt-2 text-sm leading-6 text-content-muted">
          {messages.legalNotice}
        </p>
        <p className="mt-2 text-sm leading-6 text-content-muted">
          {messages.illustrativeRateNotice}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={ui.label} htmlFor={ids.fee}>
          {messages.membershipFee}
          <input
            id={ids.fee}
            className={ui.input}
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={feeInvalid}
            aria-describedby={feeInvalid ? `${ids.fee}-error` : undefined}
            value={state.fee}
            onChange={(event) =>
              setState((current) => ({ ...current, fee: event.target.value }))
            }
          />
          {feeInvalid ? (
            <span
              id={`${ids.fee}-error`}
              role="alert"
              className="mt-2 block text-sm text-warning"
            >
              {messages.errors[errors.includes("negative_fee") ? "negative_fee" : "invalid_fee"]}
            </span>
          ) : null}
        </label>
        <div>
          <p className={ui.label}>{messages.currency}</p>
          <p className="mt-2 rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading">
            {currency}
          </p>
        </div>
        <label className={ui.label} htmlFor={ids.treatment}>
          {messages.vatTreatment}
          <select
            id={ids.treatment}
            className={ui.input}
            value={state.treatment}
            onChange={(event) =>
              setState((current) => ({
                ...current,
                treatment: event.target.value as VatTreatment,
              }))
            }
          >
            {VAT_TREATMENTS.map((treatment) => (
              <option key={treatment} value={treatment}>
                {messages.treatments[treatment]}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.label} htmlFor={ids.rate}>
          {messages.vatRate}
          <input
            id={ids.rate}
            className={ui.input}
            inputMode="decimal"
            autoComplete="off"
            disabled={!rateApplies}
            aria-invalid={rateInvalid}
            aria-describedby={rateInvalid ? `${ids.rate}-error` : undefined}
            value={state.rate}
            onChange={(event) =>
              setState((current) => ({ ...current, rate: event.target.value }))
            }
          />
          {rateInvalid ? (
            <span
              id={`${ids.rate}-error`}
              role="alert"
              className="mt-2 block text-sm text-warning"
            >
              {messages.errors.invalid_rate}
            </span>
          ) : null}
        </label>
        <label className={ui.label} htmlFor={ids.discountKind}>
          {messages.optionalDiscount}
          <select
            id={ids.discountKind}
            className={ui.input}
            value={state.discountKind}
            onChange={(event) =>
              setState((current) => ({
                ...current,
                discountKind: event.target.value as VatCalculatorDiscountKind,
                discountValue:
                  event.target.value === "none" ? "" : current.discountValue,
              }))
            }
          >
            <option value="none">{messages.noDiscount}</option>
            <option value="fixed_discount">{messages.fixedDiscount}</option>
            <option value="percent_discount">{messages.percentDiscount}</option>
          </select>
        </label>
        <label className={ui.label} htmlFor={ids.discountValue}>
          {messages.discountValue}
          <input
            id={ids.discountValue}
            className={ui.input}
            inputMode="decimal"
            autoComplete="off"
            disabled={state.discountKind === "none"}
            aria-invalid={discountInvalid}
            aria-describedby={discountInvalid ? `${ids.discountValue}-error` : undefined}
            value={state.discountValue}
            onChange={(event) =>
              setState((current) => ({
                ...current,
                discountValue: event.target.value,
              }))
            }
          />
          {discountInvalid ? (
            <span
              id={`${ids.discountValue}-error`}
              role="alert"
              className="mt-2 block text-sm text-warning"
            >
              {
                messages.errors[
                  errors.includes("negative_discount")
                    ? "negative_discount"
                    : "invalid_discount"
                ]
              }
            </span>
          ) : null}
        </label>
        <label className="flex items-start gap-2 text-sm text-content-muted sm:col-span-2">
          <input
            id={ids.includesVat}
            type="checkbox"
            className="mt-1"
            checked={state.priceIncludesVat}
            onChange={(event) =>
              setState((current) => ({
                ...current,
                priceIncludesVat: event.target.checked,
              }))
            }
          />
          {messages.priceIncludesVat}
        </label>
      </div>

      <div>
        <button
          type="button"
          className={`${ui.btnSecondary} w-full sm:w-auto`}
          onClick={() => setState(defaultState(currency))}
        >
          {messages.resetExample}
        </button>
      </div>

      {result.ok === false ? (
        errors.some(
          (error) => error === "invalid_treatment" || error === "invalid_currency"
        ) ? (
          <div className="space-y-2" role="alert">
            {errors
              .filter(
                (error) =>
                  error === "invalid_treatment" || error === "invalid_currency"
              )
              .map((error) => (
                <p key={error} className="text-sm leading-6 text-warning">
                  {messages.errors[error]}
                </p>
              ))}
          </div>
        ) : null
      ) : (
        <div className="space-y-6" aria-live="polite" id={ids.results}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FinancialIndicator
              label={messages.enteredFee}
              value={money(result.enteredFeeMinor)}
            />
            <FinancialIndicator
              label={messages.discountAmount}
              value={money(result.discountMinor)}
            />
            <FinancialIndicator
              label={messages.amountAfterDiscount}
              value={money(result.amountAfterDiscountMinor)}
            />
            <FinancialIndicator
              label={messages.vatRate}
              value={formatRate(result.rateBps)}
            />
            <FinancialIndicator
              label={messages.netAmount}
              value={money(result.selected.netMinor)}
            />
            <FinancialIndicator
              label={messages.vatAmount}
              value={money(result.selected.vatMinor)}
            />
            <FinancialIndicator
              label={messages.grossAmount}
              value={money(result.selected.grossMinor)}
            />
          </div>

          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-heading">
              {messages.comparisonTitle}
            </h3>
            <p className="text-sm leading-6 text-content-muted">
              {result.comparisonChangesAmounts
                ? messages.comparisonExplanation
                : messages.comparisonNoDifference}
            </p>
            <div className="grid gap-4 lg:grid-cols-2">
              <ComparisonCard
                title={messages.vatAdded}
                netLabel={messages.netAmount}
                vatLabel={messages.vatAmount}
                grossLabel={messages.grossAmount}
                net={money(result.exclusive.netMinor)}
                vat={money(result.exclusive.vatMinor)}
                gross={money(result.exclusive.grossMinor)}
              />
              <ComparisonCard
                title={messages.vatIncluded}
                netLabel={messages.netAmount}
                vatLabel={messages.vatAmount}
                grossLabel={messages.grossAmount}
                net={money(result.inclusive.netMinor)}
                vat={money(result.inclusive.vatMinor)}
                gross={money(result.inclusive.grossMinor)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ComparisonCard({
  title,
  netLabel,
  vatLabel,
  grossLabel,
  net,
  vat,
  gross,
}: {
  title: string;
  netLabel: string;
  vatLabel: string;
  grossLabel: string;
  net: string;
  vat: string;
  gross: string;
}) {
  return (
    <div className="rounded-2xl border border-panel bg-panel-inset p-4">
      <p className="text-sm font-semibold text-heading">{title}</p>
      <dl className="mt-4 grid gap-3">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            {netLabel}
          </dt>
          <dd className="mt-1 text-lg font-semibold text-heading">{net}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            {vatLabel}
          </dt>
          <dd className="mt-1 text-lg font-semibold text-heading">{vat}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            {grossLabel}
          </dt>
          <dd className="mt-1 text-lg font-semibold text-heading">{gross}</dd>
        </div>
      </dl>
    </div>
  );
}
