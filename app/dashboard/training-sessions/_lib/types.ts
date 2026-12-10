export type TrainingSessionStatus = "scheduled" | "cancelled";

export type TrainingSessionActionResult = {
  ok: boolean;
  message: string;
};

export type TrainingSessionListItem = {
  id: string;
  session_date: string;
  weekday: number;
  start_time: string;
  end_time: string;
  status: TrainingSessionStatus;
  notes: string | null;
  group_id: string;
  group_name: string;
  program_id: string | null;
  program_name: string | null;
  location_id: string;
  location_name: string;
  location_active: boolean;
  schedule_id: string | null;
};

export type TrainingSessionDetail = TrainingSessionListItem & {
  club_id: string;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
  roster_prepared_at: string | null;
};

export type TrainingSessionRosterMember = {
  id: number;
  first_name: string;
  last_name: string;
  photo_path: string | null;
  photoUrl: string | null;
};

export type TrainingSessionRosterState = {
  prepared: boolean;
  prepared_at: string | null;
  count: number;
  members: TrainingSessionRosterMember[];
};

export type ScheduleSessionSource = {
  id: string;
  active: boolean;
  weekday: number;
  start_time: string;
  end_time: string;
  notes: string | null;
  group_id: string;
  group_name: string;
  program_id: string | null;
  program_name: string | null;
  location_id: string;
  location_name: string;
  location_active: boolean;
};
