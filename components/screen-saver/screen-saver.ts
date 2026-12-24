export const SCREEN_SAVER_IDLE_MS = 3 * 60 * 1000;
export const SCREEN_SAVER_ACTIVITY_THROTTLE_MS = 250;
export const SCREEN_SAVER_WORKFLOW_RETRY_MS = 4000;

const CRITICAL_WORKFLOW_LABELS = [
  "Exporting…",
  "Importing…",
  "Reading file…",
  "Checking duplicates…",
  "Working…",
  "Preparing report…",
  "Saving…",
  "Saving...",
  "Deleting…",
  "Deleting...",
  "Uploading…",
  "Uploading...",
];

export function isCriticalWorkflowActive(
  root: Pick<ParentNode, "querySelector"> & { body?: { innerText?: string } | null }
): boolean {
  if (root.querySelector("[aria-busy='true']")) return true;

  const text = root.body?.innerText ?? "";
  return CRITICAL_WORKFLOW_LABELS.some((label) => text.includes(label));
}

export type ScreenSaverClock = {
  now: () => number;
  setTimeout: (callback: () => void, delayMs: number) => number;
  clearTimeout: (id: number) => void;
};

type ScreenSaverControllerOptions = {
  idleMs?: number;
  workflowRetryMs?: number;
  clock: ScreenSaverClock;
  isHidden: () => boolean;
  isCriticalWorkflowActive: () => boolean;
  onShow: () => void;
  onHide: () => void;
};

export function createScreenSaverController({
  idleMs = SCREEN_SAVER_IDLE_MS,
  workflowRetryMs = SCREEN_SAVER_WORKFLOW_RETRY_MS,
  clock,
  isHidden,
  isCriticalWorkflowActive,
  onShow,
  onHide,
}: ScreenSaverControllerOptions) {
  let timerId: number | null = null;
  let lastActivityAt = clock.now();
  let visible = false;
  let disposed = false;

  function clearTimer() {
    if (timerId === null) return;
    clock.clearTimeout(timerId);
    timerId = null;
  }

  function schedule(delayMs: number) {
    clearTimer();
    if (disposed || isHidden()) return;
    timerId = clock.setTimeout(() => {
      timerId = null;
      tryActivate();
    }, delayMs);
  }

  function hide() {
    if (!visible) return;
    visible = false;
    onHide();
  }

  function tryActivate() {
    if (disposed || visible) return;

    if (isHidden()) {
      clearTimer();
      return;
    }

    const idleFor = clock.now() - lastActivityAt;
    if (idleFor < idleMs) {
      schedule(idleMs - idleFor);
      return;
    }

    if (isCriticalWorkflowActive()) {
      schedule(workflowRetryMs);
      return;
    }

    visible = true;
    onShow();
  }

  function noteActivity() {
    if (disposed) return;
    lastActivityAt = clock.now();
    hide();
    schedule(idleMs);
  }

  function handleVisibilityChange() {
    if (disposed) return;

    if (isHidden()) {
      clearTimer();
      hide();
      return;
    }

    lastActivityAt = clock.now();
    schedule(idleMs);
  }

  function dispose() {
    disposed = true;
    clearTimer();
    hide();
  }

  schedule(idleMs);

  return {
    noteActivity,
    handleVisibilityChange,
    dispose,
    isVisible: () => visible,
  };
}
