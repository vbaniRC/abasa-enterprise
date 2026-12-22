import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";

type ModuleShellProps = {
  eyebrow?: string;
  title: string;
  description: string;
  backHref?: string;
  backLabel?: string;
  action?: ReactNode;
  heroOverflowVisible?: boolean;
  children: ReactNode;
};

export function ModuleShell({
  eyebrow,
  title,
  description,
  backHref,
  backLabel = "Back",
  action,
  heroOverflowVisible = false,
  children,
}: ModuleShellProps) {
  return (
    <main className="module-page min-h-screen bg-background px-4 py-6 text-content sm:px-6 lg:px-10">
      <div className="module-stack mx-auto flex w-full max-w-7xl flex-col gap-8">
        <section
          className={
            heroOverflowVisible
              ? "module-hero relative z-20 overflow-visible rounded-3xl border border-panel bg-panel-soft shadow-hero backdrop-panel"
              : "module-hero overflow-hidden rounded-3xl border border-panel bg-panel-soft shadow-hero backdrop-panel"
          }
        >
          {heroOverflowVisible ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
            >
              <div className="absolute inset-0 bg-hero-wash" />
            </div>
          ) : null}
          <div className="module-hero-inner relative z-10 p-6 sm:p-8 lg:p-10">
            {heroOverflowVisible ? null : (
              <div className="absolute inset-0 bg-hero-wash" />
            )}
            <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div>
                {backHref ? (
                  <Link
                    href={backHref}
                    className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-content-muted transition hover:text-heading"
                  >
                    <ArrowLeftIcon className="h-4 w-4" />
                    {backLabel}
                  </Link>
                ) : null}
                {eyebrow ? (
                  <p className="module-kicker text-sm font-medium uppercase tracking-[0.3em] text-accent-strong">
                    {eyebrow}
                  </p>
                ) : null}
                <h1 className="module-hero-title mt-4 text-4xl font-bold tracking-tight text-heading sm:text-5xl">
                  {title}
                </h1>
                <p className="mt-4 max-w-2xl text-base leading-7 text-content-muted">
                  {description}
                </p>
              </div>
              {action}
            </div>
          </div>
        </section>
        {children}
      </div>
    </main>
  );
}

export function ModuleCard({
  title,
  description,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`module-card rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8 ${className}`}
    >
      {title || description ? (
        <div className="mb-6">
          {title ? (
            <h2 className="text-2xl font-semibold text-heading">{title}</h2>
          ) : null}
          {description ? (
            <p className="mt-2 text-sm leading-6 text-content-subtle">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function ModuleChip({ children }: { children: ReactNode }) {
  return (
    <div className="module-chip rounded-2xl border border-panel bg-panel-chip px-5 py-4 text-sm text-content-muted">
      {children}
    </div>
  );
}

export function ModuleInset({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`module-inset rounded-2xl border border-panel bg-panel-inset p-4 ${className}`}
    >
      {children}
    </div>
  );
}

export function ModuleAlert({
  tone = "warning",
  children,
}: {
  tone?: "warning" | "success" | "danger";
  children: ReactNode;
}) {
  const toneClass =
    tone === "success"
      ? "border-success/25 bg-success/10 text-success"
      : tone === "danger"
        ? "border-danger/25 bg-danger/10 text-danger"
        : "border-warning/20 bg-warning/10 text-warning";

  return (
    <div className={`module-alert rounded-2xl border px-4 py-3 text-sm ${toneClass}`}>
      {children}
    </div>
  );
}

export function ModuleEmpty({
  title,
  message,
  icon,
}: {
  title: string;
  message: string;
  icon?: ReactNode;
}) {
  return (
    <div className="module-inset rounded-3xl border border-dashed border-panel-strong bg-panel-inset p-10 text-center">
      {icon ? (
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-chip text-accent-strong">
          {icon}
        </div>
      ) : null}
      <h2 className="mt-5 text-xl font-semibold text-heading">{title}</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-content-subtle">
        {message}
      </p>
    </div>
  );
}

export const ui = {
  btnPrimary:
    "ui-btn-primary inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60",
  btnSecondary:
    "ui-btn-secondary inline-flex items-center justify-center gap-2 rounded-full border border-panel px-5 py-3 text-sm font-semibold text-content-muted transition hover:border-panel-strong hover:text-heading",
  btnDanger:
    "ui-btn-danger inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition disabled:opacity-60",
  input:
    "ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none",
  label: "block text-sm font-medium text-content-muted",
  tableWrap: "ui-table-wrap overflow-x-auto rounded-3xl border border-panel",
  table: "ui-table w-full min-w-[640px] text-left",
  thead: "bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle",
  th: "px-4 py-3 font-medium",
  tr: "border-t border-panel transition hover:bg-panel-inset/80",
  td: "px-4 py-3 text-sm text-content",
  link: "font-medium text-accent-strong transition hover:text-accent",
  kicker:
    "module-kicker text-sm font-medium uppercase tracking-[0.24em] text-content-faint",
};
