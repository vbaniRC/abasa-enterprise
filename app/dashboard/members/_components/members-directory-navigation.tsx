"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

type MembersDirectoryNavigationValue = {
  pending: boolean;
  failed: boolean;
  navigate: (href: string) => void;
};

const MembersDirectoryNavigationContext =
  createContext<MembersDirectoryNavigationValue | null>(null);

const NAVIGATION_TIMEOUT_MS = 20000;

function normalizeMembersHref(href: string): string {
  const url = new URL(href, "http://members.local");
  const params = new URLSearchParams(url.search);
  const entries = Array.from(params.entries()).sort(([leftKey, leftValue], [rightKey, rightValue]) => {
    if (leftKey === rightKey) {
      return leftValue.localeCompare(rightValue);
    }
    return leftKey.localeCompare(rightKey);
  });
  const query = new URLSearchParams(entries).toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}

function currentMembersHref(): string {
  return normalizeMembersHref(
    `${window.location.pathname}${window.location.search}`
  );
}

export function MembersDirectoryNavigation({
  queryKey,
  children,
}: {
  queryKey: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [intentHref, setIntentHref] = useState<string | null>(null);
  const [historyPending, setHistoryPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [seenQueryKey, setSeenQueryKey] = useState(queryKey);
  const transitionStarted = useRef(false);
  const intentHrefRef = useRef<string | null>(null);
  const lastRequestedHrefRef = useRef<string | null>(null);
  const resumeCurrentRef = useRef(false);
  const inFlightRef = useRef(false);

  const queryChanged = queryKey !== seenQueryKey;
  if (queryChanged) {
    setSeenQueryKey(queryKey);
    setIntentHref(null);
    setHistoryPending(false);
    setFailed(false);
  }

  useLayoutEffect(() => {
    intentHrefRef.current = null;
    lastRequestedHrefRef.current = null;
    resumeCurrentRef.current = false;
    inFlightRef.current = false;
  }, [queryKey]);

  function clearOutstandingNavigation() {
    intentHrefRef.current = null;
    lastRequestedHrefRef.current = null;
    resumeCurrentRef.current = false;
    inFlightRef.current = false;
  }

  const pending =
    !queryChanged && (Boolean(intentHref) || isPending || historyPending);

  const navigate = useCallback(
    (href: string) => {
      const nextHref = normalizeMembersHref(href);
      const currentHref = currentMembersHref();
      if (nextHref === currentHref) {
        // The address bar can still show this URL while a different members
        // navigation is in flight. Returning here must supersede that intent.
        const outstandingHref =
          intentHrefRef.current ?? lastRequestedHrefRef.current;
        if (
          inFlightRef.current &&
          outstandingHref &&
          outstandingHref !== nextHref
        ) {
          resumeCurrentRef.current = true;
          intentHrefRef.current = nextHref;
          lastRequestedHrefRef.current = nextHref;
          inFlightRef.current = true;
          setFailed(false);
          setHistoryPending(false);
          setIntentHref(nextHref);
          transitionStarted.current = false;
          startTransition(() => {
            transitionStarted.current = true;
            router.push(href);
          });
        }
        return;
      }

      resumeCurrentRef.current = false;
      setFailed(false);
      setHistoryPending(false);
      intentHrefRef.current = nextHref;
      lastRequestedHrefRef.current = nextHref;
      inFlightRef.current = true;
      setIntentHref(nextHref);
      transitionStarted.current = false;
      startTransition(() => {
        transitionStarted.current = true;
        router.push(href);
      });
    },
    [router]
  );

  useEffect(() => {
    function onPopState() {
      setFailed(false);
      setHistoryPending(true);
    }

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!intentHref || isPending || !transitionStarted.current) {
      return;
    }

    // URL updates before the server payload. Keep pending until queryKey changes.
    // If the URL never moved to the requested href, the navigation failed.
    const timer = window.setTimeout(() => {
      if (currentMembersHref() !== intentHref) {
        clearOutstandingNavigation();
        setIntentHref(null);
        setFailed(true);
        return;
      }

      // Returning to the URL already rendered does not change queryKey.
      // Clear pending once that superseding navigation has settled.
      if (resumeCurrentRef.current) {
        clearOutstandingNavigation();
        setIntentHref(null);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [intentHref, isPending]);

  useEffect(() => {
    if (!pending) {
      return;
    }

    const timer = window.setTimeout(() => {
      clearOutstandingNavigation();
      setIntentHref(null);
      setHistoryPending(false);
      setFailed(true);
    }, NAVIGATION_TIMEOUT_MS);

    return () => window.clearTimeout(timer);
  }, [pending, intentHref, historyPending]);

  const value = useMemo(
    () => ({ pending, failed, navigate }),
    [pending, failed, navigate]
  );

  return (
    <MembersDirectoryNavigationContext.Provider value={value}>
      {children}
    </MembersDirectoryNavigationContext.Provider>
  );
}

export function useMembersDirectoryNavigation() {
  const value = useContext(MembersDirectoryNavigationContext);
  if (!value) {
    throw new Error("Members directory navigation is unavailable.");
  }
  return value;
}

export function MembersDirectoryResults({ children }: { children: ReactNode }) {
  const { pending, failed } = useMembersDirectoryNavigation();

  return (
    <div
      data-members-results="true"
      data-members-results-pending={pending ? "true" : "false"}
      aria-busy={pending}
    >
      <div className="mb-3 flex min-h-6 items-center justify-between gap-3">
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="text-sm text-content-muted"
        >
          {pending
            ? "Updating member results. The list below is from the previous search."
            : failed
              ? "Member results could not be updated. The previous list is still shown."
              : ""}
        </p>
        {pending ? (
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-accent motion-safe:animate-pulse"
          />
        ) : null}
      </div>
      <div
        className={
          pending
            ? "opacity-70 transition-opacity motion-reduce:transition-none"
            : "transition-opacity motion-reduce:transition-none"
        }
      >
        {children}
      </div>
    </div>
  );
}
