import "server-only";

import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type {
  ProgramDetail,
  ProgramListItem,
  ProgramOption,
} from "@/app/dashboard/programs/_lib/types";

const programIdSchema = z.string().uuid();

export function isValidProgramId(programId: string) {
  return programIdSchema.safeParse(programId).success;
}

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

export async function getClubProgramById(
  programId: string
): Promise<{ clubId: string; program: ProgramDetail } | null> {
  const parsedId = programIdSchema.safeParse(programId);

  if (!parsedId.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return null;
  }

  const { data: program, error } = await supabase
    .from("programs")
    .select("id, name, description")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load this program.");
  }

  if (!program) {
    return null;
  }

  return {
    clubId,
    program: {
      id: program.id,
      name: program.name,
      description: program.description ?? null,
    },
  };
}
