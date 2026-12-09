"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { updateMemberGroupAssignments } from "@/app/dashboard/members/_lib/group-assignment-actions";
import type {
  MemberAssignmentProgram,
  MemberGroupAssignmentActionResult,
} from "@/app/dashboard/members/_lib/types";

type MemberGroupAssignmentsProps = {
  memberId: number;
  programs: MemberAssignmentProgram[];
  initialSelectedGroupIds: string[];
  hasClubPrograms: boolean;
  hasClubGroups: boolean;
};

function secondaryGroupLabel(group: {
  level: string | null;
  ageGroup: string | null;
}) {
  const parts = [group.level, group.ageGroup].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function sortedUnique(ids: string[]) {
  return Array.from(new Set(ids)).sort();
}

export function MemberGroupAssignments({
  memberId,
  programs,
  initialSelectedGroupIds,
  hasClubPrograms,
  hasClubGroups,
}: MemberGroupAssignmentsProps) {
  const router = useRouter();
  const [selectedGroupIds, setSelectedGroupIds] = useState(() =>
    sortedUnique(initialSelectedGroupIds)
  );
  const [feedback, setFeedback] =
    useState<MemberGroupAssignmentActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggleGroup(groupId: string, checked: boolean) {
    setSelectedGroupIds((current) => {
      if (checked) {
        return sortedUnique([...current, groupId]);
      }

      return current.filter((id) => id !== groupId);
    });
    setFeedback(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    const formData = new FormData();

    for (const groupId of selectedGroupIds) {
      formData.append("groupIds", groupId);
    }

    startTransition(async () => {
      const result = await updateMemberGroupAssignments(
        memberId,
        { ok: false, message: "" },
        formData
      );

      setFeedback(result);

      if (result.selectedGroupIds) {
        setSelectedGroupIds(sortedUnique(result.selectedGroupIds));
      }

      router.refresh();
    });
  }

  if (!hasClubPrograms) {
    return (
      <p className="text-sm text-content-muted">
        No programs are available for this club.
      </p>
    );
  }

  if (!hasClubGroups || programs.length === 0) {
    return (
      <p className="text-sm text-content-muted">
        No groups are available. Create a group before assigning members.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {feedback?.message ? (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm ${
            feedback.ok
              ? "border-success/25 bg-success/10 text-success"
              : "border-danger/25 bg-danger/10 text-danger"
          }`}
          role="status"
          aria-live="polite"
        >
          {feedback.ok ? (
            <CheckCircleIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <ExclamationCircleIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          {feedback.message}
        </div>
      ) : null}

      <div className="space-y-6">
        {programs.map((program) => (
          <section key={program.id} className="space-y-3">
            <h3 className="text-base font-semibold text-heading">{program.name}</h3>
            <ul className="space-y-2">
              {program.groups.map((group) => {
                const checkboxId = `member-${memberId}-group-${group.id}`;
                const secondary = secondaryGroupLabel(group);
                const checked = selectedGroupIds.includes(group.id);

                return (
                  <li key={group.id}>
                    <label
                      htmlFor={checkboxId}
                      className="flex cursor-pointer items-start gap-3 rounded-2xl border border-panel bg-panel-inset px-4 py-3 transition hover:border-panel-strong"
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        name="groupIds"
                        value={group.id}
                        checked={checked}
                        disabled={isPending}
                        onChange={(event) =>
                          toggleGroup(group.id, event.target.checked)
                        }
                        className="mt-1 h-4 w-4 rounded border-panel bg-panel text-accent focus:ring-accent/50"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-heading">
                          {group.name}
                        </span>
                        {secondary ? (
                          <span className="mt-1 block text-xs text-content-subtle">
                            {secondary}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="submit"
          disabled={isPending}
          className={`${ui.btnPrimary} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {isPending ? "Saving..." : "Save group assignments"}
        </button>
        <p className="text-sm text-content-subtle">
          {selectedGroupIds.length} group
          {selectedGroupIds.length === 1 ? "" : "s"} selected
        </p>
      </div>
    </form>
  );
}
