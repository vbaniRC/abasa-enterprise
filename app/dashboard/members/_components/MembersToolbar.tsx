import type { ReactNode } from "react";

export type MembersToolbarProps = {
  /** Primary search control (typically SearchBar). */
  search: ReactNode;
  /** Filter controls row (program / group / status, etc.). */
  filters: ReactNode;
  /** Optional clear-filters control (Agent 2 ClearMembersFilters when present). */
  clear?: ReactNode;
  /** Optional results summary; overrides the built-in count when provided. */
  count?: ReactNode;
  /** When true, announce resultCount via aria-live="polite". */
  filtersActive?: boolean;
  /** Matching member count shown when filtersActive and count slot is omitted. */
  resultCount?: number;
  className?: string;
};

/**
 * Composition shell for Members 2.0 search + filters + clear + count.
 * Stacks on narrow viewports (no horizontal overflow); scannable row on desktop.
 */
export function MembersToolbar({
  search,
  filters,
  clear,
  count,
  filtersActive = false,
  resultCount,
  className = "",
}: MembersToolbarProps) {
  const showBuiltInCount =
    count == null && filtersActive && typeof resultCount === "number";

  const countRegion =
    count ??
    (showBuiltInCount ? (
      <p className="text-sm text-content-subtle" aria-live="polite">
        {resultCount === 1
          ? "1 member matches"
          : `${resultCount} members match`}
      </p>
    ) : null);

  return (
    <div
      className={`flex min-w-0 flex-col gap-4 ${className}`.trim()}
      data-members-toolbar="true"
    >
      <div className="min-w-0 w-full">{search}</div>

      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-4">
        <div className="grid min-w-0 w-full gap-3 sm:grid-cols-2 xl:grid-cols-3 lg:flex-1">
          {filters}
        </div>

        {(clear || countRegion) && (
          <div className="flex min-w-0 shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-end lg:justify-end">
            {clear}
            {countRegion}
          </div>
        )}
      </div>
    </div>
  );
}
