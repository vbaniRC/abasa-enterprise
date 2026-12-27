"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  getCoachIdentityState,
  grantCoachAccess,
  listCoachAccessCandidates,
  revokeCoachAccess,
  unlinkCoachLogin,
  unlinkCoachMember,
} from "@/app/dashboard/coaches/_lib/coach-identity-actions";
import {
  coachAccessLabel,
  linkedYesNo,
} from "@/app/dashboard/coaches/_lib/coach-identity";

export function CoachIdentityPanel({
  coachId,
  canWrite,
}: {
  coachId: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<Awaited<
    ReturnType<typeof getCoachIdentityState>
  > | null>(null);
  const [candidates, setCandidates] = useState<
    Array<{ id: string; label: string; role: string }>
  >([]);
  const [profileId, setProfileId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    "grant" | "revoke" | "unlink" | "unlink-login" | null
  >(null);

  useEffect(() => {
    void getCoachIdentityState(coachId).then(setState);
    void listCoachAccessCandidates(coachId).then((result) => {
      if (result.ok) {
        setCandidates(result.candidates);
      }
    });
  }, [coachId]);

  if (!state || !state.ok) {
    return (
      <p className="text-sm text-content-muted">
        {state && state.ok === false ? state.message : "Loading identity…"}
      </p>
    );
  }

  async function refresh(nextMessage: string) {
    setMessage(nextMessage);
    setState(await getCoachIdentityState(coachId));
    setConfirm(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Coach contact
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {state.contactActive ? "Active" : "Inactive"}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Linked Member
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {linkedYesNo(state.linkedMember)}
            {state.linkedMemberName ? ` · ${state.linkedMemberName}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Linked login
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {linkedYesNo(state.linkedLogin)}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Coach access
          </dt>
          <dd className="mt-1 font-semibold text-heading">
            {coachAccessLabel(state.coachAccess)}
          </dd>
        </div>
      </dl>

      {canWrite && state.identityReady ? (
        <div className="space-y-3">
          <label className="block text-sm text-content">
            Grant coach access to a verified club login
            <select
              className={`${ui.input} mt-2`}
              value={profileId}
              onChange={(event) => setProfileId(event.target.value)}
            >
              <option value="">Select a login</option>
              {candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={ui.btnPrimary}
              disabled={!profileId}
              onClick={() => setConfirm("grant")}
            >
              Enable coach access
            </button>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => setConfirm("revoke")}
            >
              Remove Coach Role
            </button>
            {state.linkedMember ? (
              <button
                type="button"
                className={ui.btnSecondary}
                onClick={() => setConfirm("unlink")}
              >
                Unlink member
              </button>
            ) : null}
            {state.linkedLogin ? (
              <button
                type="button"
                className={ui.btnSecondary}
                onClick={() => setConfirm("unlink-login")}
              >
                Unlink login
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {confirm ? (
        <div className="rounded-2xl border border-panel bg-panel-inset p-4">
          <p className="text-sm text-content">
            {confirm === "grant"
              ? "Enable coach access for the selected verified login. Existing OWNER or administrator permissions stay in place. This does not create a new login."
              : confirm === "revoke"
                ? "Revoke coach login access only. The coach contact, member record, OWNER or administrator permissions, and training history stay in place. Active assignments remain recorded, but this login will no longer open My Training Sessions."
                : confirm === "unlink-login"
                  ? "Unlink this login from the coach contact. Coach access must already be removed. The Auth account, profile, and training history stay in place."
                  : "Unlink the member from this coach contact. The member record and coach contact are kept. Login access is unchanged."}
          </p>
          <div className="mt-3 flex gap-3">
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={ui.btnPrimary}
              onClick={() =>
                void (confirm === "grant"
                  ? grantCoachAccess({ coachId, profileId })
                  : confirm === "revoke"
                    ? revokeCoachAccess({ coachId })
                    : confirm === "unlink-login"
                      ? unlinkCoachLogin({ coachId })
                      : unlinkCoachMember({ coachId })
                ).then((result) => refresh(result.message))
              }
            >
              Confirm
            </button>
          </div>
        </div>
      ) : null}

      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </div>
  );
}
