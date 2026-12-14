"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";

const SEARCH_DEBOUNCE_MS = 300;

export function SearchBar({ defaultValue = "" }: { defaultValue?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(defaultValue);
  const [isPending, startTransition] = useTransition();
  const skipDebounceRef = useRef(false);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  function applySearch(nextValue: string) {
    const trimmed = nextValue.trim();
    const current = (searchParams.get("search") ?? "").trim();
    if (trimmed === current) {
      return;
    }

    const params = new URLSearchParams(searchParams.toString());

    if (trimmed) {
      params.set("search", trimmed);
    } else {
      params.delete("search");
    }

    params.set("page", "1");
    const query = params.toString();
    startTransition(() =>
      router.push(query ? `${pathname}?${query}` : pathname)
    );
  }

  useEffect(() => {
    if (skipDebounceRef.current) {
      skipDebounceRef.current = false;
      return;
    }

    const trimmed = value.trim();
    const current = (searchParams.get("search") ?? "").trim();
    if (trimmed === current) {
      return;
    }

    const timer = window.setTimeout(() => {
      applySearch(value);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
    // Intentionally depend on value only; applySearch reads latest searchParams.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on typing
  }, [value]);

  function clearSearch() {
    skipDebounceRef.current = true;
    setValue("");
    applySearch("");
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        skipDebounceRef.current = true;
        applySearch(value);
      }}
      className="flex flex-col gap-3 sm:flex-row"
    >
      <div className="relative flex-1">
        <MagnifyingGlassIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-content-faint" />
        <input
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Search members..."
          aria-label="Search members"
          className={`${ui.input} !mt-0 pl-11 ${value ? "pr-11" : ""}`}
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
      <button type="submit" disabled={isPending} className={ui.btnPrimary}>
        Search
      </button>
    </form>
  );
}
