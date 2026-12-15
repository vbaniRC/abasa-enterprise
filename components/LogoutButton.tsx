"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";

export type LogoutButtonProps = {
  className?: string;
  children?: ReactNode;
  icon?: LucideIcon;
  label?: string;
  isCollapsed?: boolean;
  onNavigate?: () => void;
};

const GENERIC_ERROR = "Unable to sign out. Please try again.";

export default function LogoutButton({
  className,
  children,
  icon: Icon,
  label = "Logout",
  isCollapsed = false,
  onNavigate,
}: LogoutButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    if (pending) {
      return;
    }

    setPending(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        setError(GENERIC_ERROR);
        setPending(false);
        return;
      }

      // Close the mobile drawer only after logout succeeds so failure
      // messages stay visible while the session is still active.
      onNavigate?.();
      router.push("/auth/login");
      router.refresh();
    } catch {
      setError(GENERIC_ERROR);
      setPending(false);
    }
  };

  const content =
    children ??
    (
      <>
        {Icon ? (
          <Icon
            aria-hidden="true"
            className={clsx(
              "h-5 w-5 shrink-0 transition-opacity duration-[180ms] ease-in-out group-hover:opacity-100",
              "opacity-70"
            )}
            strokeWidth={2}
          />
        ) : null}
        <span
          className={clsx(
            "overflow-hidden whitespace-nowrap transition-[opacity,width] duration-[275ms] ease-in-out",
            isCollapsed ? "w-0 opacity-0" : "w-auto opacity-100"
          )}
        >
          {label}
        </span>
        {isCollapsed ? (
          <span className="pointer-events-none absolute left-[calc(100%+0.75rem)] top-1/2 z-[80] -translate-y-1/2 whitespace-nowrap rounded-md border border-border/70 bg-surface-overlay px-2.5 py-1.5 text-xs font-medium text-content opacity-0 shadow-lg transition-opacity duration-[180ms] ease-in-out group-hover:opacity-100">
            {label}
          </span>
        ) : null}
      </>
    );

  return (
    <>
      <button
        type="button"
        aria-label={label}
        disabled={pending}
        onClick={handleClick}
        className={clsx(className, pending && "cursor-not-allowed opacity-60")}
      >
        {content}
      </button>
      {error ? (
        <p className="mt-1 px-1 text-xs text-red-500" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
