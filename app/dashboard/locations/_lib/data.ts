import "server-only";

import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type {
  LocationDetail,
  LocationListItem,
} from "@/app/dashboard/locations/_lib/types";

const locationIdSchema = z.string().uuid();

const locationSelect =
  "id, club_id, name, address, city, description, active, recommended_max_athletes, created_at";

function toLocationDetail(row: {
  id: string;
  club_id: string;
  name: string;
  address: string | null;
  city: string | null;
  description: string | null;
  active: boolean;
  recommended_max_athletes: number | null;
  created_at: string | null;
}): LocationDetail {
  return {
    id: row.id,
    club_id: row.club_id,
    name: row.name,
    address: row.address ?? null,
    city: row.city ?? null,
    description: row.description ?? null,
    active: row.active,
    recommended_max_athletes: row.recommended_max_athletes ?? null,
    created_at: row.created_at ?? null,
  };
}

export function isValidLocationId(locationId: string) {
  return locationIdSchema.safeParse(locationId).success;
}

export async function getClubLocations(): Promise<{
  clubId: string | null;
  locations: LocationListItem[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, locations: [] };
  }

  const { data, error } = await supabase
    .from("locations")
    .select(
      "id, name, address, city, active, recommended_max_athletes"
    )
    .eq("club_id", clubId)
    .order("active", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    throw new Error("Unable to load locations for this club.");
  }

  return {
    clubId,
    locations: (data ?? []).map((location) => ({
      id: location.id,
      name: location.name,
      address: location.address ?? null,
      city: location.city ?? null,
      active: location.active,
      recommended_max_athletes: location.recommended_max_athletes ?? null,
    })),
  };
}

export async function getClubLocationById(
  locationId: string
): Promise<{ clubId: string; location: LocationDetail } | null> {
  const parsedId = locationIdSchema.safeParse(locationId);

  if (!parsedId.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return null;
  }

  const { data, error } = await supabase
    .from("locations")
    .select(locationSelect)
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load this location.");
  }

  if (!data) {
    return null;
  }

  return {
    clubId,
    location: toLocationDetail(data),
  };
}
