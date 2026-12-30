"use client";

import { useRef, useState } from "react";

import { ModuleAlert, ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { ConfirmDialog } from "@/app/dashboard/communications/_components/ConfirmDialog";
import { sendE4DTestEmailAction } from "@/app/dashboard/communications/_lib/e4d-owner-send-action";
import type { E4DOwnerSendView } from "@/lib/communications/e4d-owner-send";
import type { CommunicationsCopy } from "@/app/dashboard/communications/_lib/i18n";

function resultText(result: E4DOwnerSendView, copy: CommunicationsCopy) {
  if (result.code === "gates_still_open") return copy.e4dResultGatesOpen;
  if (result.outcome === "delivered") return copy.e4dResultDelivered;
  if (result.outcome === "accepted") return copy.e4dResultAccepted;
  if (result.outcome === "outcome_unknown") return copy.e4dResultUnknown;
  return copy.e4dResultBlocked;
}

export function E4DOwnerSendButton({ copy }: { copy: CommunicationsCopy }) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [result, setResult] = useState<E4DOwnerSendView | null>(null);

  async function sendOnce() {
    if (inFlight.current || locked) return;
    inFlight.current = true;
    setBusy(true);
    setConfirmOpen(false);
    try {
      const next = await sendE4DTestEmailAction();
      if (next.code === "in_flight") return;
      setResult(next);
      if (next.terminal) setLocked(true);
    } catch {
      setResult({
        outcome: "outcome_unknown",
        code: "timeout",
        providerAccepted: false,
        deliveryProven: false,
        terminal: true,
      });
      setLocked(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <ModuleCard title={copy.e4dSendTitle} description={copy.e4dSendHelp}>
      <button
        type="button"
        className={ui.btnPrimary}
        disabled={busy || locked}
        onClick={() => {
          if (!busy && !locked) setConfirmOpen(true);
        }}
      >
        {copy.e4dSendButton}
      </button>
      {result ? (
        <div className="mt-4">
          <ModuleAlert
            tone={
              result.outcome === "delivered"
                ? "success"
                : result.outcome === "accepted"
                  ? "warning"
                  : "danger"
            }
          >
            {resultText(result, copy)}
          </ModuleAlert>
        </div>
      ) : null}
      {confirmOpen ? (
        <ConfirmDialog
          title={copy.e4dSendButton}
          body={copy.e4dSendConfirm}
          confirmLabel={copy.e4dSendButton}
          cancelLabel={copy.cancel}
          busy={busy}
          onConfirm={() => void sendOnce()}
          onCancel={() => {
            if (!busy) setConfirmOpen(false);
          }}
        />
      ) : null}
    </ModuleCard>
  );
}
