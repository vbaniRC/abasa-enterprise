import Link from "next/link";
import type { ReactNode } from "react";

import { ModuleEmpty, ui } from "@/app/dashboard/_components/ModuleShell";
import { formatFeeDate } from "@/app/dashboard/payments/_lib/fee-display";
import { bpsToPercentString, formatMoney } from "@/app/dashboard/payments/_lib/money";
import type { BillingFrequency, MemberOverride, OverrideKind } from "@/app/dashboard/payments/_lib/pricing";

const FREQUENCY_UNIT: Record<BillingFrequency, string> = {
  monthly: "month",
  quarterly: "quarter",
  annually: "year",
  one_time: "one-time",
};

const FREQUENCY_NAME: Record<BillingFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  annually: "Annually",
  one_time: "One-time",
};

const OVERRIDE_KIND_LABEL: Record<OverrideKind, string> = {
  exemption: "Full exemption",
  custom_fee: "Custom membership amount",
  explicit_fee: "Explicit fee selection",
  percent_discount: "Percentage discount",
  fixed_discount: "Fixed-amount discount",
};

export function frequencyUnit(frequency: string | null | undefined): string | null {
  if (!frequency) return null;
  return FREQUENCY_UNIT[frequency as BillingFrequency] ?? frequency;
}

export function frequencyName(frequency: string | null | undefined): string {
  if (!frequency) return "Any billing period";
  return FREQUENCY_NAME[frequency as BillingFrequency] ?? frequency;
}

export function overrideKindLabel(kind: string | null | undefined): string {
  if (!kind) return "None";
  return OVERRIDE_KIND_LABEL[kind as OverrideKind] ?? kind;
}

export function formatConfiguredFee(
  amountMinor: number,
  currency: string,
  frequency: string,
  locale = "en"
): string {
  const amount = formatMoney(amountMinor, currency, locale);
  const unit = frequencyUnit(frequency);
  return unit ? `${amount} / ${unit}` : amount;
}

export function PaymentsFormGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

export function PaymentsFieldSpan({ children }: { children: ReactNode }) {
  return <div className="sm:col-span-2">{children}</div>;
}

export function FinancialIndicator({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex min-h-[7.5rem] flex-col justify-between rounded-2xl border border-panel bg-panel-inset p-4 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="mt-3 break-words text-2xl font-semibold tracking-tight text-heading sm:text-[1.75rem]">
        {value}
      </p>
      {hint ? <p className="mt-2 text-xs leading-5 text-content-subtle">{hint}</p> : null}
    </div>
  );
}

export function VatNotice({
  title = "VAT notice",
  message,
  disclaimer,
  tone = "warning",
}: {
  title?: string;
  message: string;
  disclaimer?: string;
  tone?: "warning" | "info";
}) {
  const warning = tone === "warning";
  return (
    <aside
      className={
        warning
          ? "rounded-2xl border border-warning/25 bg-warning/10 px-4 py-3"
          : "rounded-2xl border border-panel bg-panel-inset px-4 py-3"
      }
      role={warning ? "status" : undefined}
    >
      <p
        className={
          warning
            ? "text-xs font-semibold uppercase tracking-[0.16em] text-warning"
            : "text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle"
        }
      >
        {title}
      </p>
      <p className={`mt-2 text-sm leading-6 ${warning ? "text-heading" : "text-content"}`}>
        {message}
      </p>
      {disclaimer ? (
        <p className="mt-2 text-sm leading-6 text-content-muted">{disclaimer}</p>
      ) : null}
    </aside>
  );
}

export function PaymentsEmptyState({
  title,
  message,
  actionHref,
  actionLabel,
}: {
  title: string;
  message: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="space-y-4">
      <ModuleEmpty title={title} message={message} />
      {actionHref && actionLabel ? (
        <p className="text-center">
          <Link href={actionHref} className={ui.link}>
            {actionLabel}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

export function FeeFact({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <div className="mt-1 break-words text-sm leading-6 text-heading">{value}</div>
    </div>
  );
}

export function CurrentOverrideSummary({
  override,
  locale = "en",
}: {
  override: MemberOverride | null;
  locale?: string;
}) {
  if (!override) {
    return (
      <div className="rounded-2xl border border-panel bg-panel-inset p-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
          Current override
        </p>
        <p className="mt-2 text-sm leading-6 text-content-muted">
          No individual override is saved. Group fees and family discounts still apply.
        </p>
      </div>
    );
  }

  const amount =
    override.amountMinor !== null && override.currency
      ? formatMoney(override.amountMinor, override.currency, locale)
      : null;
  const percent =
    override.percentBps !== null ? `${bpsToPercentString(override.percentBps)}%` : null;

  return (
    <div className="rounded-2xl border border-panel bg-panel-inset p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        Current override
      </p>
      <p className="mt-2 text-lg font-semibold text-heading">
        {overrideKindLabel(override.kind)}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {amount ? <FeeFact label="Amount" value={amount} /> : null}
        {percent ? <FeeFact label="Discount" value={percent} /> : null}
        <FeeFact label="Billing frequency" value={frequencyName(override.frequency)} />
        <FeeFact label="Effective from" value={formatFeeDate(override.effectiveFrom)} />
        <FeeFact
          label="End date"
          value={override.effectiveTo ? formatFeeDate(override.effectiveTo) : "None"}
        />
        <FeeFact label="Reason" value={override.reason} />
      </div>
    </div>
  );
}
