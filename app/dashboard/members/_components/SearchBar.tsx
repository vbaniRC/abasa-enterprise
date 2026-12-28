"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { useMembersDirectoryNavigation } from "@/app/dashboard/members/_components/members-directory-navigation";

const SEARCH_DEBOUNCE_MS = 300;

/** Latest query string from the live URL (avoids stale debounce closures). */
function readLiveSearchParams(
  fallback: ReturnType<typeof useSearchParams>
): URLSearchParams {
  if (typeof window !== "undefined") {
    return new URLSearchParams(window.location.search);
  }
  return new URLSearchParams(fallback.toString());
}

export function SearchBar({ defaultValue = "" }: { defaultValue?: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { pending, navigate } = useMembersDirectoryNavigation();
  const [value, setValue] = useState(defaultValue);
  const skipDebounceRef = useRef(false);
  const lastDefaultRef = useRef(defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (defaultValue === lastDefaultRef.current) {
      return;
    }
    lastDefaultRef.current = defaultValue;
    setValue(defaultValue);
  }, [defaultValue]);

  function applySearch(nextValue: string): boolean {
    const trimmed = nextValue.trim();
    const liveParams = readLiveSearchParams(searchParams);
    const current = (liveParams.get("search") ?? "").trim();
    if (trimmed === current) {
      return false;
    }

    // Merge onto the live URL so a pending debounce cannot wipe a filter /
    // page / clear navigation that landed after typing started.
    const params = new URLSearchParams(liveParams.toString());

    if (trimmed) {
      params.set("search", trimmed);
    } else {
      params.delete("search");
    }

    params.set("page", "1");
    const query = params.toString();
    navigate(query ? `${pathname}?${query}` : pathname);
    return true;
  }

  useEffect(() => {
    if (skipDebounceRef.current) {
      skipDebounceRef.current = false;
      return;
    }

    const trimmed = value.trim();
    const current = (
      readLiveSearchParams(searchParams).get("search") ?? ""
    ).trim();
    if (trimmed === current) {
      return;
    }

    const timer = window.setTimeout(() => {
      applySearch(value);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
    // Debounce on typing only; applySearch reads the live URL at fire time.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on typing
  }, [value]);

  function clearSearch() {
    const navigated = applySearch("");
    if (navigated) {
      skipDebounceRef.current = true;
    }
    setValue("");
    inputRef.current?.focus();
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const navigated = applySearch(value);
        // Only suppress the next debounce when submit actually navigated.
        // An unchanged submit must not set skipDebounceRef or the next edit
        // is dropped when the effect consumes the stale flag.
        if (navigated) {
          skipDebounceRef.current = true;
        }
      }}
      className="flex flex-col gap-3 sm:flex-row"
      aria-busy={pending}
    >
      <div className="relative flex-1">
        <MagnifyingGlassIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-content-faint" />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Search members..."
          aria-label="Search members"
          className={`${ui.input} !mt-0 pl-11 [&::-webkit-search-cancel-button]:hidden ${value ? "pr-11" : ""}`}
        />
        {value ? (
          <button
            type="button"
            onClick={clearSearch}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-content-faint transition hover:bg-panel-inset hover:text-heading"
            aria-label="Clear search"
          >
            <XMarkIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <button type="submit" className={ui.btnPrimary}>
        {pending ? "Updating…" : "Search"}
      </button>
    </form>
  );
}
