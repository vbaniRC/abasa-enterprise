"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  assignMemberAsCoach,
  getMemberCoachLinkState,
} from "@/app/dashboard/coaches/_lib/coach-identity-actions";

export function MemberAssignCoachAction({
  memberId,
  memberName,
  onDone,
}: {
  memberId: number;
  memberName: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [linkedCoachId, setLinkedCoachId] = useState<string | null>(null);
  const [linkedCoachName, setLinkedCoachName] = useState<string | null>(null);
  const [unlinkedCoaches, setUnlinkedCoaches] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [existingCoachId, setExistingCoachId] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [identityReady, setIdentityReady] = useState(false);

  async function openDialog() {
    setLoading(true);
    setMessage(null);
    const state = await getMemberCoachLinkState(memberId);
    setLoading(false);

    if (state.ok === false) {
      setMessage(state.message);
      setOpen(true);
      return;
    }

    setLinkedCoachId(state.linkedCoachId);
    setLinkedCoachName(state.linkedCoachName);
    setUnlinkedCoaches(state.unlinkedCoaches);
    setCanWrite(state.canWrite && state.identityReady);
    setIdentityReady(state.identityReady);
    setOpen(true);
  }

  async function confirmAssign() {
    setLoading(true);
    const result = await assignMemberAsCoach({
      memberId,
      existingCoachId: existingCoachId || undefined,
    });
    setLoading(false);
    setMessage(result.message);
    if (result.ok && result.coachId) {
      setLinkedCoachId(result.coachId);
      router.refresh();
    }
  }

  return (
    <>
      <button
        type="button"
        role="menuitem"
        className="block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading"
        onClick={(event) => {
          event.stopPropagation();
          void openDialog();
        }}
      >
        Assign as Coach
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="w-full max-w-lg rounded-3xl border border-panel bg-panel p-6 shadow-panel">
            <h2 className="text-lg font-semibold text-heading">Assign as Coach</h2>
            <p className="mt-2 text-sm text-content-muted">
              {memberName} stays a member. This creates or links a coach contact
              and does not grant login access.
            </p>

            {!identityReady ? (
              <p className="mt-4 text-sm text-content-muted">
                Coach identity linking is being prepared and is not yet available.
              </p>
            ) : linkedCoachId ? (
              <p className="mt-4 text-sm text-content">
                Already linked to {linkedCoachName || "a coach contact"}.
              </p>
            ) : (
              <label className="mt-4 block text-sm text-content">
                Link an existing unlinked coach contact, or leave blank to create
                a new contact from this member.
                <select
                  className={`${ui.input} mt-2`}
                  value={existingCoachId}
                  onChange={(event) => setExistingCoachId(event.target.value)}
                >
                  <option value="">Create a new coach contact</option>
                  {unlinkedCoaches.map((coach) => (
                    <option key={coach.id} value={coach.id}>
                      {coach.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {message ? (
              <p className="mt-3 text-sm text-content-muted">{message}</p>
            ) : null}

            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                className={ui.btnSecondary}
                onClick={() => {
                  setOpen(false);
                  onDone?.();
                }}
              >
                Close
              </button>
              {linkedCoachId ? (
                <a
                  href={`/dashboard/coaches/${linkedCoachId}`}
                  className={ui.btnPrimary}
                >
                  Open coach profile
                </a>
              ) : (
                <button
                  type="button"
                  className={ui.btnPrimary}
                  disabled={!canWrite || loading}
                  onClick={() => void confirmAssign()}
                >
                  Confirm
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
