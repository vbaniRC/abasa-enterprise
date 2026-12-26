"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  filterMembers,
  memberDisplayName,
  type SearchableMember,
} from "@/app/dashboard/payments/_lib/member-search";

export function MemberSearchSelect({
  members,
  name = "member_id",
  label = "Member",
  required = false,
  defaultMemberId,
  onMemberChange,
}: {
  members: SearchableMember[];
  name?: string;
  label?: string;
  required?: boolean;
  defaultMemberId?: number | null;
  onMemberChange?: (memberId: number | null) => void;
}) {
  const generatedId = useId();
  const inputId = `${generatedId}-member-search`;
  const listId = `${generatedId}-member-results`;
  const rootRef = useRef<HTMLDivElement>(null);
  const initial = members.find((member) => member.id === defaultMemberId) ?? null;
  const [query, setQuery] = useState(initial ? memberDisplayName(initial) : "");
  const [selected, setSelected] = useState<SearchableMember | null>(initial);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const results = useMemo(() => filterMembers(members, query), [members, query]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  function choose(member: SearchableMember) {
    setSelected(member);
    setQuery(memberDisplayName(member));
    setOpen(false);
    onMemberChange?.(member.id);
  }

  function clearSelection() {
    setSelected(null);
    setQuery("");
    setActiveIndex(0);
    onMemberChange?.(null);
  }

  return (
    <div ref={rootRef} className="relative">
      <label className={ui.label} htmlFor={inputId}>
        {label}
      </label>
      <input type="hidden" name={name} value={selected?.id ?? ""} />
      <input
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        required={required}
        value={selected ? String(selected.id) : ""}
        onChange={() => undefined}
      />
      <input
        id={inputId}
        className={ui.input}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-required={required}
        aria-activedescendant={open && results[activeIndex] ? `${listId}-${results[activeIndex].id}` : undefined}
        autoComplete="off"
        placeholder="Search by first or last name"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected(null);
          setOpen(true);
          setActiveIndex(0);
          onMemberChange?.(null);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActiveIndex((current) => Math.min(current + 1, Math.max(results.length - 1, 0)));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((current) => Math.max(current - 1, 0));
          } else if (event.key === "Enter" && open && results[activeIndex]) {
            event.preventDefault();
            choose(results[activeIndex]);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {selected ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-panel bg-panel-inset px-4 py-3">
          <p className="text-sm font-medium text-heading">Selected: {memberDisplayName(selected)}</p>
          <button type="button" className={ui.btnSecondary} onClick={clearSelection}>
            Clear
          </button>
        </div>
      ) : null}
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-2 max-h-64 w-full overflow-auto rounded-2xl border border-panel bg-surface-overlay p-2 shadow-panel"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-content-muted">No members match this search.</li>
          ) : (
            results.map((member, index) => (
              <li
                key={member.id}
                id={`${listId}-${member.id}`}
                role="option"
                aria-selected={index === activeIndex}
              >
                <button
                  type="button"
                  className={`w-full rounded-xl px-3 py-2 text-left text-sm ${
                    index === activeIndex ? "bg-panel-inset text-heading" : "text-content"
                  }`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(member)}
                >
                  {memberDisplayName(member)}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
