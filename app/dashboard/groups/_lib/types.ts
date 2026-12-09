import type { ProgramOption } from "@/app/dashboard/programs/_lib/types";

export type GroupListItem = {
  id: string;
  name: string;
};

export type GroupDetail = {
  id: string;
  program_id: string;
  name: string;
  level: string | null;
  age_group: string | null;
  description: string | null;
  min_age: number | null;
  max_age: number | null;
};

export type GroupActionResult = {
  ok: boolean;
  message: string;
};

export type { ProgramOption };
