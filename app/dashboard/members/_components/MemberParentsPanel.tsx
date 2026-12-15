"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  unlinkMemberParent,
  type LinkedParentRecord,
} from "@/app/dashboard/members/_lib/member-parents-actions";

type MemberParentsPanelProps = {
  memberId: number;
  memberName: string;
  initialParents: LinkedParentRecord[];
};

export function MemberParentsPanel({
  memberId,
  memberName,
  initialParents,
}: MemberParentsPanelProps) {
  const router = useRouter();
  const [parents, setParents] = useState(initialParents);
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleUnlink(parentId: number) {
    const confirmed = window.confirm(
      "Remove this parent link from the member? The parent record itself is not deleted."
    );

    if (!confirmed) {
      return;
    }

    startTransition(() => {
      void unlinkMemberParent(memberId, parentId).then((result) => {
        if (!result.ok) {
          setMessage(result.message);
          return;
        }

        setParents((current) =>
          current.filter((parent) => parent.parentId !== parentId)
        );
        setMessage(null);
        router.refresh();
      });
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-8 text-content">
      <h1 className="text-3xl font-bold text-heading">Parents of {memberName}</h1>

      <div className="rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="mb-4 text-xl font-semibold text-heading">Linked Parents</h2>

        {parents.length === 0 ? (
          <p className="text-content-subtle">No parents linked.</p>
        ) : null}

        {parents.map((parent) => (
          <div
            key={parent.parentId}
            className="flex items-center justify-between border-b border-panel py-2"
          >
            <div>
              <p className="font-medium text-heading">
                {parent.firstName} {parent.lastName}
              </p>
              <p className="text-sm text-content-muted">{parent.email || "—"}</p>
              <p className="text-sm text-content-muted">{parent.phone || "—"}</p>
            </div>

            <button
              type="button"
              disabled={isPending}
              onClick={() => handleUnlink(parent.parentId)}
              className="rounded-full border border-danger/25 px-3 py-1 text-sm font-semibold text-danger transition hover:bg-danger/10 disabled:opacity-60"
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="text-xl font-semibold text-heading">Add Parent</h2>
        <p className="text-sm text-content-muted">
          Global parent search and create are temporarily unavailable. Parent
          tenancy (`parents.club_id` or an equivalent join-only directory design)
          must be decided before club-scoped search or new parent creation can be
          restored safely.
        </p>
        <p className="text-sm text-content-subtle">
          Linking an existing club-linked parent by ID remains available on the
          server (`linkMemberParent`) once a safe discovery UI exists.
        </p>
      </div>

      {message ? (
        <p className="rounded-2xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
          {message}
        </p>
      ) : null}
    </div>
  );
}
