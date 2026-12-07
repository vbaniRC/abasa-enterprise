"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";

export function MemberSearch({ defaultValue = "" }: { defaultValue?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(defaultValue);
  const [isPending, startTransition] = useTransition();

  function updateSearch(nextValue: string) {
    const params = new URLSearchParams(searchParams.toString());

    if (nextValue) {
      params.set("search", nextValue);
    } else {
      params.delete("search");
    }

    params.set("page", "1");
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        updateSearch(value.trim());
      }}
      className="flex flex-col gap-3 sm:flex-row"
    >
      <div className="relative flex-1">
        <MagnifyingGlassIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-content-faint" />
        <input
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Search members by name..."
          className={`${ui.input} !mt-0 py-3 pl-11`}
        />
      </div>
      <button
        type="submit"
        disabled={isPending}
        className={`rounded-2xl ${ui.btnPrimary} disabled:opacity-60`}
      >
        Search
      </button>
      {defaultValue ? (
        <button
          type="button"
          onClick={() => {
            setValue("");
            updateSearch("");
          }}
          className={`rounded-2xl ${ui.btnSecondary}`}
        >
          <XMarkIcon className="h-4 w-4" />
          Clear
        </button>
      ) : null}
    </form>
  );
}
