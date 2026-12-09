import "server-only";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type {
  ProgramListItem,
  ProgramOption,
} from "@/app/dashboard/programs/_lib/types";

export async function getClubProgramOptions(): Promise<{
  clubId: string | null;
  programs: ProgramOption[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, programs: [] };
  }

  const { data, error } = await supabase
    .from("programs")
    .select("id, name")
    .eq("club_id", clubId)
    .order("name", { ascending: true });

  if (error) {
    throw new Error("Unable to load programs for this club.");
  }

  return {
    clubId,
    programs: (data ?? []).map((program) => ({
      id: program.id,
      name: program.name,
    })),
  };
}

export async function getClubProgramList(): Promise<{
  clubId: string | null;
  programs: ProgramListItem[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, programs: [] };
  }

  const { data, error } = await supabase
    .from("programs")
    .select("id, name, description")
    .eq("club_id", clubId)
    .order("name", { ascending: true });

  if (error) {
    throw new Error("Unable to load programs for this club.");
  }

  return {
    clubId,
    programs: (data ?? []).map((program) => ({
      id: program.id,
      name: program.name,
      description: program.description ?? null,
    })),
  };
}
