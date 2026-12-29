"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import {
  BadgeCheck,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CreditCard,
  LayoutDashboard,
  Mail,
  Layers,
  LogOut,
  MapPin,
  Settings,
  User,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { NavLinkKey } from "@/app/dashboard/_lib/authz-shared";
import LogoutButton from "@/components/LogoutButton";

export type SidebarLink = {
  key: NavLinkKey;
  name: string;
  href: string;
  icon: LucideIcon;
};

type SidebarItemProps = Omit<SidebarLink, "key"> & {
  isActive: boolean;
  isCollapsed: boolean;
  onNavigate: () => void;
};

export const ALL_SIDEBAR_LINKS: SidebarLink[] = [
  { key: "dashboard", name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { key: "members", name: "Members", href: "/dashboard/members", icon: Users },
  { key: "parents", name: "Parents & Guardians", href: "/dashboard/parents", icon: UserRound },
  { key: "groups", name: "Groups", href: "/dashboard/groups", icon: Layers },
  { key: "programs", name: "Programs", href: "/dashboard/programs", icon: BookOpen },
  { key: "locations", name: "Locations", href: "/dashboard/locations", icon: MapPin },
  { key: "schedules", name: "Schedules", href: "/dashboard/schedules", icon: CalendarDays },
  {
    key: "training-sessions",
    name: "Training Sessions",
    href: "/dashboard/training-sessions",
    icon: CalendarClock,
  },
  {
    key: "my-training-sessions",
    name: "My Training Sessions",
    href: "/dashboard/my-training-sessions",
    icon: CalendarClock,
  },
  { key: "coaches", name: "Coaches", href: "/dashboard/coaches", icon: BadgeCheck },
  { key: "attendance", name: "Attendance", href: "/dashboard/attendance", icon: CalendarCheck },
  { key: "payments", name: "Payments", href: "/dashboard/payments", icon: CreditCard },
  {
    key: "communications",
    name: "Communications",
    href: "/dashboard/communications/emailing",
    icon: Mail,
  },
  { key: "settings", name: "Club Settings", href: "/dashboard/settings", icon: Settings },
  { key: "access", name: "Access", href: "/dashboard/access", icon: User },
  { key: "logout", name: "Logout", href: "#logout", icon: LogOut },
];

const LINK_BY_KEY: Partial<Record<NavLinkKey, SidebarLink>> = Object.fromEntries(
  ALL_SIDEBAR_LINKS.map((link) => [link.key, link])
);

function linksForNavKeys(navKeys: NavLinkKey[]): SidebarLink[] {
  return navKeys.flatMap((key) => {
    const link = LINK_BY_KEY[key];
    return link ? [link] : [];
  });
}

function isRouteActive(pathname: string, href: string) {
  if (href === "/dashboard") {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarItem({
  name,
  href,
  icon: Icon,
  isActive,
  isCollapsed,
  onNavigate,
}: SidebarItemProps) {
  return (
    <Link
      href={href}
      aria-label={name}
      onClick={onNavigate}
      className={clsx(
        "group relative flex h-11 items-center gap-3 rounded-lg border-l-[3px] text-sm transition-all duration-[180ms] ease-in-out",
        isCollapsed ? "justify-center px-0" : "px-4",
        isActive
          ? "border-accent bg-accent/10 font-semibold text-accent-strong"
          : "border-transparent text-content-muted hover:border-accent/40 hover:bg-accent/10 hover:text-content"
      )}
    >
      <Icon
        aria-hidden="true"
        className={clsx(
          "h-5 w-5 shrink-0 transition-opacity duration-[180ms] ease-in-out group-hover:opacity-100",
          isActive ? "opacity-100" : "opacity-70"
        )}
        strokeWidth={2}
      />

      <span
        className={clsx(
          "overflow-hidden whitespace-nowrap transition-[opacity,width] duration-[275ms] ease-in-out",
          isCollapsed ? "w-0 opacity-0" : "w-auto opacity-100"
        )}
      >
        {name}
      </span>

      {isCollapsed ? (
        <span className="pointer-events-none absolute left-[calc(100%+0.75rem)] top-1/2 z-[80] -translate-y-1/2 whitespace-nowrap rounded-md border border-border/70 bg-surface-overlay px-2.5 py-1.5 text-xs font-medium text-content opacity-0 shadow-lg transition-opacity duration-[180ms] ease-in-out group-hover:opacity-100">
          {name}
        </span>
      ) : null}
    </Link>
  );
}

export default function Sidebar({
  navKeys,
  coachesLabel = "Coaches",
}: {
  navKeys?: NavLinkKey[];
  coachesLabel?: string;
}) {
  const pathname = usePathname();
  const links = linksForNavKeys(navKeys ?? []).map((link) =>
    link.key === "coaches" ? { ...link, name: coachesLabel } : link
  );
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [isTriggerHovered, setIsTriggerHovered] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1023px)");
    const syncViewport = () => {
      setIsMobileViewport(mediaQuery.matches);
      if (!mediaQuery.matches) {
        setIsMobileOpen(false);
      }
    };

    syncViewport();
    mediaQuery.addEventListener("change", syncViewport);

    return () => mediaQuery.removeEventListener("change", syncViewport);
  }, []);

  useEffect(() => {
    if (!isMobileOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isMobileOpen]);

  const isExpanded = !isCollapsed;
  const triggerGlyph = isTriggerHovered
    ? (!isMobileOpen && isMobileViewport) || isCollapsed
      ? ">"
      : "<"
    : "|";

  const handleOpenMobile = () => {
    setIsMobileOpen(true);
    setIsCollapsed(false);
  };

  const handleToggleCollapsed = () => {
    setIsCollapsed((current) => !current);
  };

  const handleNavigate = () => {
    if (isMobileViewport) {
      setIsMobileOpen(false);
    }
  };

  const triggerHoverProps = {
    onBlur: () => setIsTriggerHovered(false),
    onFocus: () => setIsTriggerHovered(true),
    onMouseEnter: () => setIsTriggerHovered(true),
    onMouseLeave: () => setIsTriggerHovered(false),
  };

  const triggerSurfaceClassName =
    "flex h-11 w-7 items-center justify-center border border-border/70 bg-background text-content-subtle shadow-sm transition-colors duration-[180ms] ease-in-out hover:bg-surface-raised hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

  return (
    <>
      {isMobileOpen ? (
        <button
          type="button"
          aria-label="Close sidebar"
          className="fixed inset-0 z-40 bg-black/60 transition-opacity duration-[275ms] ease-in-out lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      ) : null}

      {/*
        Mobile open control uses CSS (lg:hidden) so it is available on first
        paint before the viewport matchMedia effect runs. Do not gate it on
        isMobileViewport — that caused a late-appearing opener while the
        drawer was already off-canvas.
      */}
      {!isMobileOpen ? (
        <button
          type="button"
          aria-label="Expand sidebar"
          aria-expanded={false}
          {...triggerHoverProps}
          onClick={handleOpenMobile}
          className={clsx(
            triggerSurfaceClassName,
            "fixed left-0 top-1/2 z-[60] -translate-y-1/2 rounded-r-md border-l-0 lg:hidden"
          )}
        >
          <span className="font-mono text-lg leading-none">{triggerGlyph}</span>
        </button>
      ) : null}

      <aside
        className={clsx(
          "fixed inset-y-0 left-0 z-50 flex h-dvh shrink-0 flex-col border-r border-border/70 bg-background text-content shadow-xl transition-[transform,width] duration-[275ms] ease-in-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:shadow-none",
          isCollapsed ? "w-[72px]" : "w-[260px]",
          isMobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        <div
          className={clsx(
            "flex h-20 items-center border-b border-border/60 transition-[padding] duration-[275ms] ease-in-out",
            isCollapsed ? "justify-center px-0" : "px-6"
          )}
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-sm font-bold text-accent-strong">
            A
          </div>

          <div
            className={clsx(
              "ml-3 overflow-hidden transition-[opacity,width] duration-[275ms] ease-in-out",
              isCollapsed ? "w-0 opacity-0" : "w-auto opacity-100"
            )}
          >
            <p className="whitespace-nowrap text-sm font-semibold text-content">
              ABASA Sport
            </p>
            <p className="whitespace-nowrap text-xs text-content-subtle">Workspace</p>
          </div>
        </div>

        <nav
          aria-label="Dashboard navigation"
          className={clsx(
            "flex flex-1 flex-col gap-1.5 py-5 transition-[padding] duration-[275ms] ease-in-out",
            isCollapsed ? "px-3" : "px-4"
          )}
        >
          {links.map((item) =>
            item.key === "logout" ? (
              <LogoutButton
                key={item.key}
                icon={item.icon}
                label={item.name}
                isCollapsed={isCollapsed}
                onNavigate={handleNavigate}
                className={clsx(
                  "group relative flex h-11 w-full items-center gap-3 rounded-lg border-l-[3px] text-sm transition-all duration-[180ms] ease-in-out",
                  isCollapsed ? "justify-center px-0" : "px-4",
                  "border-transparent text-content-muted hover:border-accent/40 hover:bg-accent/10 hover:text-content"
                )}
              />
            ) : (
              <SidebarItem
                key={item.key}
                name={item.name}
                href={item.href}
                icon={item.icon}
                isActive={isRouteActive(pathname, item.href)}
                isCollapsed={isCollapsed}
                onNavigate={handleNavigate}
              />
            )
          )}
        </nav>

        {/*
          Right-edge collapse control: always on desktop (lg+). On mobile it is
          only useful while the drawer is open (aside on-screen).
        */}
        <button
          type="button"
          aria-label={isExpanded ? "Collapse sidebar" : "Expand sidebar"}
          aria-expanded={isExpanded}
          {...triggerHoverProps}
          onClick={handleToggleCollapsed}
          className={clsx(
            triggerSurfaceClassName,
            "absolute right-0 top-1/2 z-10 -translate-y-1/2 translate-x-1/2 rounded-md",
            !isMobileOpen && "max-lg:hidden"
          )}
        >
          <span className="font-mono text-lg leading-none">{triggerGlyph}</span>
        </button>
      </aside>
    </>
  );
}
