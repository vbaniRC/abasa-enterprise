"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { AddMemberParentForms } from "@/app/dashboard/members/_components/AddMemberParentForms";
import {
  unlinkMemberParent,
  type LinkedParentRecord,
} from "@/app/dashboard/members/_lib/member-parents-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import { PARENT_RELATION_OPTIONS } from "@/app/dashboard/parents/_lib/parent-input";

type MemberParentsPanelProps = {
  memberId: number;
  memberName: string;
  initialParents: LinkedParentRecord[];
  canWrite: boolean;
  canSearch: boolean;
  canCreate: boolean;
};

function relationLabel(relation: string | null) {
  return (
    PARENT_RELATION_OPTIONS.find((option) => option.value === relation)?.label ??
    relation ??
    "Parent"
  );
}

export function MemberParentsPanel({
  memberId,
  memberName,
  initialParents,
  canWrite,
  canSearch,
  canCreate,
}: MemberParentsPanelProps) {
  const router = useRouter();
  const [parents, setParents] = useState(initialParents);
  const [message, setMessage] = useState<string | null>(
    canWrite ? null : PARENT_MANAGEMENT_PREPARED_MESSAGE
  );
  const [isPending, startTransition] = useTransition();

  function handleUnlink(parentId: number) {
    if (!canWrite) {
      return;
    }

    const confirmed = window.confirm(
      "Remove this parent link from the member? The parent record itself is not deleted."
    );

    if (!confirmed) {
      return;
    }

    startTransition(() => {
      void unlinkMemberParent(memberId, parentId)
        .then((result) => {
          if (!result.ok) {
            setMessage(result.message);
            return;
          }

          setParents((current) =>
            current.filter((parent) => parent.parentId !== parentId)
          );
          setMessage(result.message);
          router.refresh();
        })
        .catch(() => {
          setMessage("Could not remove this parent link. Refresh and try again.");
        });
    });
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="text-lg font-semibold text-heading">Linked parents</h2>
        <p className="mt-1 text-sm text-content-muted">Parents of {memberName}</p>
        {parents.length === 0 ? (
          <p className="mt-4 text-sm text-content-subtle">No parents linked.</p>
        ) : (
          <ul className="mt-4 divide-y divide-panel">
            {parents.map((parent) => (
              <li
                key={parent.parentId}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="font-medium text-heading">
                    {parent.firstName} {parent.lastName}
                  </p>
                  <p className="text-sm text-content-muted">
                    {relationLabel(parent.relation)}
                  </p>
                  <p className="text-sm text-content-muted">{parent.email || "No email"}</p>
                  <p className="text-sm text-content-muted">{parent.phone || "No phone"}</p>
                </div>
                <button
                  type="button"
                  disabled={!canWrite || isPending}
                  onClick={() => handleUnlink(parent.parentId)}
                  className="rounded-full border border-danger/25 px-3 py-1 text-sm font-semibold text-danger transition hover:bg-danger/10 disabled:opacity-60"
                >
                  Unlink
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AddMemberParentForms
        memberId={memberId}
        canWrite={canWrite}
        canSearch={canSearch}
        canCreate={canCreate}
      />

      {message ? (
        <p className="rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-content-muted">
          {message}
        </p>
      ) : null}
    </div>
  );
}
