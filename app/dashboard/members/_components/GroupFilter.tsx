"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { buildMembersHref } from "@/app/dashboard/members/_components/filterUrl";
import { useMembersDirectoryNavigation } from "@/app/dashboard/members/_components/members-directory-navigation";
import {
  membersGroupFilterLabel,
  parseMembersGroupFilter,
  serializeMembersGroupFilter,
} from "@/app/dashboard/members/_lib/members-group-filter";
import type { MembersGroupFilterOption } from "@/app/dashboard/members/_lib/types";

type PendingGroupNav = {
  seq: string;
};

type GroupFilterProps = {
  groups: MembersGroupFilterOption[];
  value: string;
  groupSeq: string;
  search: string;
  status: string;
  program: string;
};

export function GroupFilter({
  groups,
  value,
  groupSeq,
  search,
  status,
  program,
}: GroupFilterProps) {
  const { navigate: navigateDirectory } = useMembersDirectoryNavigation();
  const [open, setOpen] = useState(false);
  const [draftIds, setDraftIds] = useState<string[] | null>(null);
  const [pendingGroups, setPendingGroups] = useState<PendingGroupNav[]>([]);
  const [seenValue, setSeenValue] = useState(value);
  const [seenNav, setSeenNav] = useState(groupSeq);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  if (value !== seenValue || groupSeq !== seenNav) {
    const arrivedIndex = pendingGroups.findIndex((item) => item.seq === groupSeq);
    setSeenValue(value);
    setSeenNav(groupSeq);
    if (arrivedIndex === -1 || arrivedIndex === pendingGroups.length - 1) {
      setDraftIds(null);
      setPendingGroups([]);
    } else {
      setPendingGroups(pendingGroups.slice(arrivedIndex + 1));
    }
  }

  const selectedIds = draftIds ?? parseMembersGroupFilter(value);
  const selectedIdsRef = useRef(selectedIds);
  const selectedSet = new Set(selectedIds);
  const selectedNames = groups
    .filter((group) => selectedSet.has(group.id))
    .map((group) => group.name);
  const label = membersGroupFilterLabel(selectedNames);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);

  function navigate(nextIds: readonly string[]) {
    const serialized = serializeMembersGroupFilter(nextIds);
    const nextSelected = parseMembersGroupFilter(serialized);
    selectedIdsRef.current = nextSelected;
    const seq = crypto.randomUUID();
    setPendingGroups((current) => [...current, { seq }]);
    setDraftIds(nextSelected);
    const href = buildMembersHref({
      search,
      status,
      program,
      group: serialized,
      page: 1,
    });
    const separator = href.includes("?") ? "&" : "?";
    navigateDirectory(`${href}${separator}groupSeq=${seq}`);
  }

  function toggleGroup(groupId: string) {
    const current = selectedIdsRef.current;
    const next = current.includes(groupId)
      ? current.filter((id) => id !== groupId)
      : [...current, groupId];
    navigate(next);
  }

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function focusOption(index: number) {
    const options = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []
    );
    options[index]?.focus();
  }

  function handleListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const options = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []
    );
    if (options.length === 0) return;

    const active = document.activeElement;
    const currentIndex = options.findIndex(
      (option) => option === active || option.contains(active)
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(currentIndex < 0 ? 0 : (currentIndex + 1) % options.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(
        currentIndex < 0 ? options.length - 1 : (currentIndex - 1 + options.length) % options.length
      );
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      focusOption(options.length - 1);
      return;
    }

    if ((event.key === "Enter" || event.key === " ") && currentIndex >= 0) {
      event.preventDefault();
      const groupId = options[currentIndex]?.dataset.groupId;
      if (groupId) {
        toggleGroup(groupId);
      }
    }
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <p className={ui.label} id={`${listId}-label`}>
        Group
      </p>
      <button
        ref={buttonRef}
        type="button"
        className={`${ui.input} flex items-center justify-between gap-3 text-left`}
        aria-label="Filter by group"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            window.setTimeout(() => focusOption(event.key === "ArrowUp" ? groups.length - 1 : 0), 0);
          }
        }}
      >
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDownIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>

      {open ? (
        <div
          className="absolute left-0 right-0 z-30 mt-2 max-h-72 w-full min-w-0 overflow-y-auto rounded-2xl border border-panel bg-surface-overlay p-2 shadow-panel"
          onKeyDown={handleListKeyDown}
        >
          <div className="mb-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full border border-panel px-3 py-1.5 text-xs font-semibold text-content-muted transition hover:border-panel-strong hover:text-heading disabled:opacity-60"
              disabled={groups.length === 0}
              onClick={() => navigate(groups.map((group) => group.id))}
            >
              Select All
            </button>
            <button
              type="button"
              className="rounded-full border border-panel px-3 py-1.5 text-xs font-semibold text-content-muted transition hover:border-panel-strong hover:text-heading disabled:opacity-60"
              disabled={selectedIds.length === 0}
              onClick={() => {
                navigate([]);
                buttonRef.current?.focus();
              }}
            >
              Clear Selection
            </button>
          </div>

          <div
            id={listId}
            role="listbox"
            aria-label="Filter by group"
            aria-multiselectable="true"
            className="flex flex-col gap-1"
          >
            {groups.length === 0 ? (
              <p className="px-3 py-2 text-sm text-content-subtle">No groups available.</p>
            ) : (
              groups.map((group) => {
                const checked = selectedSet.has(group.id);
                return (
                  <div
                    key={group.id}
                    role="option"
                    tabIndex={0}
                    data-group-id={group.id}
                    aria-selected={checked}
                    className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading focus:bg-panel-inset focus:outline-none"
                    onClick={(event) => {
                      event.currentTarget.focus();
                      toggleGroup(group.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      tabIndex={-1}
                      checked={checked}
                      readOnly
                      aria-hidden="true"
                      className="pointer-events-none h-4 w-4 rounded border-panel bg-panel text-accent focus:ring-accent/50"
                    />
                    <span className="min-w-0 break-words">{group.name}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
