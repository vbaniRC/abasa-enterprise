/**
 * Locations Foundation v1 types.
 *
 * Future Schedules capacity contract (NOT implemented here):
 * - Multiple Groups may share a Location at overlapping times.
 * - Location/time overlap is valid and must never be blocked solely for sharing a venue.
 * - `recommended_max_athletes` is advisory only — never a hard booking limit.
 * - Future Schedules UX may warn when peak concurrent athletes (from members_groups,
 *   interval-aware) exceeds this value; Schedule save must still succeed.
 * - Do not sum every overlapping Schedule blindly; compute peak simultaneous load.
 */

export type LocationRecord = {
  id: string;
  club_id: string;
  name: string;
  address: string | null;
  city: string | null;
  description: string | null;
  active: boolean;
  /** Advisory recommended max athletes. Null means no limit set — not zero. */
  recommended_max_athletes: number | null;
  created_at: string | null;
};

export type LocationListItem = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  active: boolean;
  recommended_max_athletes: number | null;
};

export type LocationDetail = LocationRecord;

export type LocationActionResult = {
  ok: boolean;
  message: string;
};
