import Link from "next/link";
import {
  CalendarDaysIcon,
  Cog6ToothIcon,
  UserGroupIcon,
  UserPlusIcon,
} from "@heroicons/react/24/outline";

type QuickAction = {
  href: string;
  title: string;
  description: string;
  icon: typeof UserPlusIcon;
};

export const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    href: "/dashboard/members/add",
    title: "Add Member",
    description: "Create a new member profile for your club.",
    icon: UserPlusIcon,
  },
  {
    href: "/dashboard/groups",
    title: "Manage Groups",
    description: "Organize members into training groups.",
    icon: UserGroupIcon,
  },
  {
    href: "/dashboard/schedules",
    title: "Training Schedule",
    description: "Plan and review recurring training times.",
    icon: CalendarDaysIcon,
  },
  {
    href: "/dashboard/settings",
    title: "Club Settings",
    description: "Update club preferences and account options.",
    icon: Cog6ToothIcon,
  },
] as const;

export function QuickActions() {
  return (
    <section className="dashboard-card dashboard-actions rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8">
      <div>
        <p className="dashboard-kicker text-sm font-medium uppercase tracking-[0.24em] text-content-faint">
          Quick actions
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-heading">
          Manage your club
        </h2>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;

          return (
            <Link
              key={action.href}
              href={action.href}
              className="dashboard-action group flex items-start gap-4 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-accent/40 hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <span className="dashboard-action-icon shrink-0 rounded-2xl bg-accent/10 p-3 text-accent-strong transition group-hover:bg-accent/20">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-heading">
                  {action.title}
                </span>
                <span className="mt-0.5 block text-sm text-content-subtle">
                  {action.description}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export default QuickActions;
