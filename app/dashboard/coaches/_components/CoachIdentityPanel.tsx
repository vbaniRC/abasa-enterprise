"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  CoachLoginIdentityCard,
  CoachMemberIdentityCard,
} from "@/app/dashboard/coaches/_components/CoachIdentityCards";
import { CoachLoginRoleDialog } from "@/app/dashboard/coaches/_components/CoachLoginRoleDialog";
import {
  changeLoginRoleToCoach,
  getCoachIdentityState,
  grantCoachAccess,
  listCoachAccessCandidates,
  revokeCoachAccess,
  unlinkCoachLogin,
  unlinkCoachMember,
} from "@/app/dashboard/coaches/_lib/coach-identity-actions";
import { linkedLoginDisplayName } from "@/app/dashboard/coaches/_lib/coach-identity";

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
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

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

  const linkedLoginId = state.linkedLoginId;

  async function refresh(nextMessage: string) {
    setMessage(nextMessage);
    setState(await getCoachIdentityState(coachId));
    setConfirm(null);
    setRoleDialogOpen(false);
    setRoleError(null);
    router.refresh();
  }

  async function confirmRoleChange() {
    if (roleBusy) {
      return;
    }

    setRoleBusy(true);
    setRoleError(null);
    try {
      if (!linkedLoginId) {
        setRoleError("This coach contact has no linked login.");
        return;
      }
      const result = await changeLoginRoleToCoach({
        coachId,
        profileId: linkedLoginId,
      });
      if (!result.ok) {
        setRoleError(result.message);
        return;
      }
      await refresh(result.message);
    } catch {
      setRoleError("This login role could not be changed. Refresh and try again.");
    } finally {
      setRoleBusy(false);
    }
  }

  const memberActions =
    canWrite && state.identityReady && state.linkedMember ? (
      <button
        type="button"
        className={ui.btnSecondary}
        onClick={() => setConfirm("unlink")}
      >
        Unlink member
      </button>
    ) : null;

  const loginActions =
    canWrite && state.identityReady ? (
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
          {state.canChangeLoginRoleToCoach ? (
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => {
                setRoleError(null);
                setRoleDialogOpen(true);
              }}
            >
              Change Login Role to Coach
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
    ) : null;

  return (
    <div className="space-y-6">
      <CoachMemberIdentityCard
        linked={state.linkedMember}
        memberId={state.linkedMemberId}
        memberName={state.linkedMemberName}
      >
        {memberActions}
      </CoachMemberIdentityCard>

      <CoachLoginIdentityCard
        linked={state.linkedLogin}
        loginName={state.linkedLoginName}
        loginRole={state.linkedLoginRole}
        loginIsOwner={state.linkedLoginIsOwner}
        coachAccess={state.coachAccess}
      >
        {loginActions}
      </CoachLoginIdentityCard>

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
          <div className="mt-3 flex flex-wrap gap-3">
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

      <CoachLoginRoleDialog
        open={roleDialogOpen}
        personName={linkedLoginDisplayName(state.linkedLoginName)}
        busy={roleBusy}
        error={roleError}
        onCancel={() => {
          if (!roleBusy) {
            setRoleDialogOpen(false);
            setRoleError(null);
          }
        }}
        onConfirm={() => {
          void confirmRoleChange();
        }}
      />

      {message ? (
        <p className="text-sm text-content-muted" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
