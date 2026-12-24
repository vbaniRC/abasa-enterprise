"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  executeMembersSafeReset,
  preflightMembersSafeReset,
} from "@/app/dashboard/members/_lib/safe-reset-actions";
import { MEMBERS_SAFE_RESET_CONFIRMATION } from "@/app/dashboard/members/_lib/safe-reset-gate";
import type { MembersSafeResetPreflight } from "@/app/dashboard/members/_lib/safe-reset-types";

function CountRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-panel py-2 text-sm last:border-b-0">
      <span className="text-content-muted">{label}</span>
      <span className="font-semibold text-heading">{value}</span>
    </div>
  );
}

export function MembersSafeResetDangerZone() {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<MembersSafeResetPreflight | null>(
    null
  );
  const resetInFlight = useRef(false);

  async function openDialog() {
    setBusy(true);
    setMessage(null);
    setConfirmation("");
    try {
      const result = await preflightMembersSafeReset();
      if (result.ok === false) {
        setPreflight(null);
        setMessage(result.message);
        setOpen(true);
        return;
      }
      setPreflight(result);
      setOpen(true);
    } catch {
      setMessage("Unable to prepare the club members reset.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmReset() {
    if (!preflight || busy || resetInFlight.current) {
      return;
    }

    if (confirmation !== MEMBERS_SAFE_RESET_CONFIRMATION) {
      return;
    }

    resetInFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const fresh = await preflightMembersSafeReset();
      if (fresh.ok === false) {
        setPreflight(null);
        setMessage(fresh.message);
        return;
      }

      setPreflight(fresh);

      if (fresh.fingerprint !== preflight.fingerprint) {
        setMessage(
          "Member data changed after the preflight. Review the latest counts and try again."
        );
        return;
      }

      const result = await executeMembersSafeReset({
        confirmation,
        fingerprint: fresh.fingerprint,
      });
      setMessage(result.message);
      if (!result.ok) {
        return;
      }

      setOpen(false);
      setConfirmation("");
      router.refresh();
    } catch {
      setMessage("Unable to reset club members.");
    } finally {
      resetInFlight.current = false;
      setBusy(false);
    }
  }

  const confirmationMatches =
    confirmation === MEMBERS_SAFE_RESET_CONFIRMATION;
  const canExecute = Boolean(
    preflight?.writesEnabled &&
      preflight.constraintsVerified &&
      confirmationMatches &&
      !busy
  );

  return (
    <section className="rounded-3xl border border-danger/30 bg-danger/5 p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-danger">
        Danger Zone
      </p>
      <h2 className="mt-2 text-2xl font-semibold text-heading">
        Reset Club Members
      </h2>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-content">
        Prepare this club for a new member import. Eligible members are
        permanently deleted. Members referenced by historical training records
        or other protected dependencies stay in place and are deactivated.
        Parent records, groups, coaches, and training history are preserved.
      </p>
      <button
        type="button"
        className={`${ui.btnDanger} mt-5`}
        disabled={busy}
        onClick={() => {
          void openDialog();
        }}
      >
        {busy && !open ? "Preparing reset..." : "Reset Club Members"}
      </button>
      {message && !open ? (
        <p className="mt-4 rounded-2xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
          {message}
        </p>
      ) : null}

      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-danger/30 bg-surface-overlay shadow-panel"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="overflow-y-auto p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-danger">
              DANGER: CLUB MEMBERS RESET
            </p>
            <h3 id={titleId} className="mt-2 text-lg font-semibold text-heading">
              Reset Club Members
            </h3>
            <p className="mt-3 text-sm leading-6 text-content">
              This operation will permanently delete eligible members and
              deactivate protected members. Historical training records, parent
              records, groups and coaches will be preserved.
            </p>
            <p className="mt-2 text-sm font-semibold text-danger">
              Permanent deletion cannot be undone.
            </p>

            {preflight ? (
              <div className="mt-5 rounded-2xl border border-panel bg-panel-inset px-4 py-2">
                <CountRow label="Club name" value={preflight.clubName} />
                <CountRow
                  label="Total existing members"
                  value={preflight.totalMembers}
                />
                <CountRow
                  label="Members eligible for deletion"
                  value={preflight.eligibleForDeletion}
                />
                <CountRow
                  label="Members requiring deactivation"
                  value={preflight.requiringDeactivation}
                />
                <CountRow
                  label="Members blocked by other dependencies"
                  value={preflight.blockedByOtherDependencies}
                />
                <CountRow
                  label="Parent relationships affected"
                  value={preflight.parentRelationshipsAffected}
                />
                <CountRow
                  label="Group memberships affected"
                  value={preflight.groupMembershipsAffected}
                />
                <CountRow
                  label="Historical training relationships preserved"
                  value={preflight.historicalTrainingRelationshipsPreserved}
                />
                <CountRow
                  label="Financial records requiring protection"
                  value={preflight.financialRecordsRequiringProtection}
                />
              </div>
            ) : null}

            {preflight && !preflight.writesEnabled ? (
              <p className="mt-4 text-sm text-content-muted">
                Safe Reset is prepared and is not available until writes are
                explicitly enabled.
              </p>
            ) : null}

            {message ? (
              <p className="mt-4 rounded-2xl border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-danger">
                {message}
              </p>
            ) : null}
            </div>

            <div className="border-t border-panel px-6 py-4">
              {preflight ? (
                <label className="mb-4 block">
                  <span className={ui.label}>
                    Type {MEMBERS_SAFE_RESET_CONFIRMATION} to confirm
                  </span>
                  <input
                    className={ui.input}
                    value={confirmation}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </label>
              ) : null}
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  className={ui.btnSecondary}
                  disabled={busy}
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={ui.btnDanger}
                  disabled={!canExecute}
                  onClick={() => {
                    void confirmReset();
                  }}
                >
                  {busy ? "Resetting..." : "Permanently Reset Club Members"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
