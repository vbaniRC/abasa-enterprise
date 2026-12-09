export type ProgramOption = {
  id: string;
  name: string;
};

export type ProgramListItem = ProgramOption & {
  description: string | null;
};

export type CreateGroupActionResult = {
  ok: boolean;
  message: string;
};
