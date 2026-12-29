export const MANAGER_ROLES = ["owner", "admin", "superadmin"] as const;

export type ManagerRole = (typeof MANAGER_ROLES)[number];

export type NavLinkKey =
  | "dashboard"
  | "members"
  | "parents"
  | "groups"
  | "programs"
  | "locations"
  | "schedules"
  | "training-sessions"
  | "my-training-sessions"
  | "my-work-hours"
  | "coaches"
  | "attendance"
  | "payments"
  | "settings"
  | "profile"
  | "access"
  | "logout";

export type DashboardAccessLike = {
  canManageClub: boolean;
  role: string | null;
  coachAccess?: boolean;
};

export function hasCoachCapability(access: {
  role: string | null | undefined;
  coachAccess?: boolean | null;
}): boolean {
  if (typeof access.coachAccess === "boolean") {
    return access.coachAccess;
  }

  return access.role === "coach";
}

export function isClubManagerProfile(profile: {
  role: string | null | undefined;
  is_owner: boolean | null | undefined;
}): boolean {
  return (
    Boolean(profile.is_owner) ||
    MANAGER_ROLES.includes((profile.role ?? "") as ManagerRole)
  );
}

/**
 * Existing club OWNER signals. Club creation sets profiles.is_owner.
 * profiles.role = 'owner' is the explicit OWNER role.
 * admin, superadmin, and other manager roles are not owners by themselves.
 */
export function isClubOwnerProfile(profile: {
  role: string | null | undefined;
  is_owner: boolean | null | undefined;
}): boolean {
  return Boolean(profile.is_owner) || profile.role === "owner";
}

/**
 * Role gate for manager-only routes. Missing club_id is allowed through so
 * callers can render EmptyClubDashboard / empty module states instead of
 * redirecting into a loop with /dashboard/access.
 */
export function allowsClubManagerAccess(access: {
  profile: unknown;
  canManageClub: boolean;
}): boolean {
  return Boolean(access.profile) && access.canManageClub;
}

/**
 * Role-aware navigation keys. Coaches get My Training Sessions only.
 */
export function navKeysForAccess(access: DashboardAccessLike): NavLinkKey[] {
  if (access.canManageClub) {
    const keys: NavLinkKey[] = [
      "dashboard",
      "members",
      "parents",
      "groups",
      "programs",
      "locations",
      "schedules",
      "training-sessions",
      "coaches",
      "attendance",
      "payments",
      "settings",
      "logout",
    ];

    if (hasCoachCapability(access)) {
      keys.splice(
        keys.indexOf("training-sessions") + 1,
        0,
        "my-training-sessions",
        "my-work-hours"
      );
    }

    return keys;
  }

  if (hasCoachCapability(access)) {
    return ["my-training-sessions", "my-work-hours", "access", "logout"];
  }

  return ["access", "logout"];
}

export function isCoachProfile(access: DashboardAccessLike): boolean {
  return hasCoachCapability(access) && !access.canManageClub;
}
