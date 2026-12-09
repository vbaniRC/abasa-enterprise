import type { MemberStatus } from "@/app/dashboard/members/_lib/types";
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

export type GroupDetailsMember = {
  id: number;
  first_name: string;
  last_name: string;
  status: MemberStatus;
  photoUrl: string | null;
};

export type GroupDetails = {
  id: string;
  name: string;
  program_id: string;
  program_name: string | null;
  level: string | null;
  age_group: string | null;
  description: string | null;
  min_age: number | null;
  max_age: number | null;
  members: GroupDetailsMember[];
};

export type GroupActionResult = {
  ok: boolean;
  message: string;
};

export type { ProgramOption };
