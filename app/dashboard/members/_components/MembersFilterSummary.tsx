import type { ReactNode } from "react";

export type MembersFilterChip = {
  key: string;
  label: string;
};

type MembersFilterSummaryProps = {
  /** Total matching members for the current filter set. */
  count: number;
  /** Human-readable active filter chips (search/status/program/group). */
  chips?: MembersFilterChip[];
  /** Optional clear control (e.g. `<ClearMembersFilters />`). */
  clearAffordance?: ReactNode;
  className?: string;
};

export function MembersFilterSummary({
  count,
  chips = [],
  clearAffordance,
  className = "",
}: MembersFilterSummaryProps) {
  const memberLabel = count === 1 ? "member" : "members";
  const hasChips = chips.length > 0;

  return (
    <div
      className={`flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <p
        className="text-sm text-content-subtle"
        aria-live="polite"
        aria-atomic="true"
      >
        {count} {memberLabel}
        {hasChips ? " matching current filters" : ""}
      </p>

      {hasChips || clearAffordance ? (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex rounded-full border border-panel bg-panel-chip px-3 py-1 text-xs font-semibold text-content-muted"
            >
              {chip.label}
            </span>
          ))}
          {clearAffordance}
        </div>
      ) : null}
    </div>
  );
}
