/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import {
  ArrowUpTrayIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  PencilSquareIcon,
  PlusIcon,
  UserCircleIcon,
  UserGroupIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  getClubForUser,
  getMemberStats,
  getRecentActivity,
  type DashboardClub,
  type MemberStats,
  type RecentActivity,
} from "@/app/dashboard/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type StatCardProps = {
  label: string;
  value: string | number;
  helper: string;
  icon: typeof UserGroupIcon;
  accent: string;
};

const quickActions = [
  {
    href: "/dashboard/members/add",
    label: "Add Member",
    description: "Create a new member profile.",
    icon: PlusIcon,
  },
  {
    href: "/dashboard/members",
    label: "View Members",
    description: "Search and manage club members.",
    icon: UserGroupIcon,
  },
  {
    href: "/dashboard/club/edit",
    label: "Edit Club",
    description: "Update club details and contact info.",
    icon: PencilSquareIcon,
  },
  {
    href: "/dashboard/club/logo",
    label: "Upload Logo",
    description: "Refresh your club branding.",
    icon: ArrowUpTrayIcon,
  },
];

function formatDate(value: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function StatCard({ label, value, helper, icon: Icon, accent }: StatCardProps) {
  return (
    <article className="dashboard-metric rounded-3xl border border-panel bg-panel p-6 shadow-panel">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-content-muted">{label}</p>
          <p className="dashboard-metric-value mt-5 text-4xl font-bold text-heading">
            {value}
          </p>
        </div>
        <div className={`dashboard-metric-icon rounded-2xl p-3 ${accent}`}>
          <Icon className="h-6 w-6" />
        </div>
      </div>
      <p className="mt-4 text-sm text-content-subtle">{helper}</p>
    </article>
  );
}

function ClubOverview({ club }: { club: DashboardClub }) {
  return (
    <section className="dashboard-card dashboard-overview rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
        <div className="dashboard-logo flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-panel bg-panel-inset">
          {club.logo_url ? (
            <img
              src={club.logo_url}
              alt={`${club.name} logo`}
              className="h-full w-full object-cover"
            />
          ) : (
            <UserGroupIcon className="h-12 w-12 text-content-faint" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="dashboard-kicker text-sm font-medium uppercase tracking-[0.24em] text-content-faint">
            Club overview
          </p>
          <h2 className="mt-2 text-3xl font-semibold text-heading">
            {club.name}
          </h2>
          <p className="mt-2 text-content-subtle">
            {[club.city, club.country].filter(Boolean).join(", ") ||
              "Location not set"}
          </p>
        </div>
        <div className="dashboard-meta grid gap-3 sm:grid-cols-2 lg:w-[28rem]">
          <div className="dashboard-inset rounded-2xl border border-panel bg-panel-inset p-4">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
              Owner
            </p>
            <p className="mt-2 font-semibold text-heading">
              {club.owner?.full_name || club.owner?.email || "Not assigned"}
            </p>
          </div>
          <div className="dashboard-inset rounded-2xl border border-panel bg-panel-inset p-4">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
              Created
            </p>
            <p className="mt-2 font-semibold text-heading">
              {formatDate(club.created_at)}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function RecentActivityList({
  activities,
}: {
  activities: RecentActivity[];
}) {
  return (
    <section className="dashboard-card dashboard-activity rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="dashboard-kicker text-sm font-medium uppercase tracking-[0.24em] text-content-faint">
            Recent activity
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-heading">
            Recent Members Added
          </h2>
        </div>
        <span className="dashboard-chip w-fit rounded-full border border-panel px-4 py-2 text-sm text-content-muted">
          Latest 5 entries
        </span>
      </div>

      <div className="mt-8 space-y-4">
        {activities.length > 0 ? (
          activities.map((activity) => (
            <div
              key={activity.id}
              className="dashboard-inset flex gap-4 rounded-2xl border border-panel bg-panel-inset p-4"
            >
              <div className="dashboard-activity-dot mt-1 h-3 w-3 rounded-full bg-accent-strong shadow-lg shadow-accent/40" />
              <div>
                <p className="font-medium text-heading">{activity.description}</p>
                <p className="mt-1 text-sm text-content-subtle">
                  {activity.action} - {formatDate(activity.created_at)}
                </p>
              </div>
            </div>
          ))
        ) : (
          <div className="dashboard-inset rounded-2xl border border-dashed border-panel-strong bg-panel-inset p-6 text-center text-content-subtle">
            No recent member activity yet.
          </div>
        )}
      </div>
    </section>
  );
}

function QuickActions() {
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
        {quickActions.map((action) => {
          const Icon = action.icon;

          return (
            <Link
              key={action.href}
              href={action.href}
              className="dashboard-action flex items-center gap-4 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-accent/40 hover:bg-accent/10"
            >
              <span className="dashboard-action-icon rounded-2xl bg-accent/10 p-3 text-accent-strong">
                <Icon className="h-5 w-5" />
              </span>
              <span>
                <span className="block font-semibold text-heading">
                  {action.label}
                </span>
                <span className="text-sm text-content-subtle">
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

function EmptyClubDashboard() {
  return (
    <main className="dashboard-home min-h-screen bg-background px-4 py-6 text-content sm:px-6 lg:px-10">
      <div className="dashboard-stack mx-auto flex w-full max-w-7xl flex-col gap-8">
        <section className="dashboard-alert rounded-3xl border border-warning/20 bg-warning/10 p-8 shadow-panel">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-warning">
            Dashboard
          </p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight text-heading">
            Club not found
          </h1>
          <p className="mt-4 max-w-2xl text-warning/80">
            Your profile is not assigned to a club yet, so dashboard metrics
            cannot be loaded.
          </p>
        </section>
      </div>
    </main>
  );
}

function buildStats(stats: MemberStats) {
  return [
    {
      label: "Total Members",
      value: stats.totalMembers,
      helper: "All members in your club.",
      icon: UserGroupIcon,
      accent: "bg-accent/10 text-accent-strong",
    },
    {
      label: "Active Members",
      value: stats.activeMembers,
      helper: "Members marked active.",
      icon: CheckCircleIcon,
      accent: "bg-success/10 text-success",
    },
    {
      label: "Inactive Members",
      value: stats.inactiveMembers,
      helper: "Members currently inactive.",
      icon: XCircleIcon,
      accent: "bg-content-subtle/10 text-content-muted",
    },
    {
      label: "Club Age",
      value: `${stats.clubAgeDays}d`,
      helper: "Days since the club was created.",
      icon: CalendarDaysIcon,
      accent: "bg-warning/10 text-warning",
    },
  ];
}

export default async function DashboardPage() {
  const access = await requireClubManager();
  const club = await getClubForUser(access.user.id);

  if (!club) {
    return <EmptyClubDashboard />;
  }

  const [stats, activities] = await Promise.all([
    getMemberStats(club.id, club.created_at),
    getRecentActivity(club.id),
  ]);
  const statCards = buildStats(stats);

  return (
    <main className="dashboard-home min-h-screen bg-background px-4 py-6 text-content sm:px-6 lg:px-10">
      <div className="dashboard-stack mx-auto flex w-full max-w-7xl flex-col gap-8">
        <section className="dashboard-hero overflow-hidden rounded-3xl border border-panel bg-panel-soft shadow-hero backdrop-panel">
          <div className="dashboard-hero-inner relative p-6 sm:p-8 lg:p-10">
            <div className="absolute inset-0 bg-hero-wash" />

            <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-3xl">
                <p className="dashboard-kicker text-sm font-medium uppercase tracking-[0.3em] text-accent-strong">
                  Dashboard home
                </p>
                <h1 className="dashboard-hero-title mt-4 text-4xl font-bold tracking-tight text-heading sm:text-3xl">
                  Welcome back to {club.name}
                </h1>
                <p className="mt-4 max-w-2xl text-base leading-7 text-content-muted">
                  Live club metrics, recent member activity, and daily
                  management shortcuts are scoped to your authenticated club.
                </p>
              </div>

              <div className="dashboard-chip rounded-2xl border border-panel bg-panel-chip px-5 py-4 text-sm text-content-muted">
                <p className="font-semibold text-heading">Today&apos;s focus</p>
                <p className="mt-1 text-content-muted">
                  Keep member records and club details current.
                </p>
              </div>
            </div>
          </div>
        </section>

        <ClubOverview club={club} />

        <section
          aria-label="Dashboard statistics"
          className="dashboard-metrics grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
        >
          {statCards.map((stat) => (
            <StatCard
              key={stat.label}
              {...stat}
            />
          ))}
        </section>

        <div className="dashboard-secondary grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <RecentActivityList activities={activities} />
          <QuickActions />
        </div>
      </div>
    </main>
  );
}
