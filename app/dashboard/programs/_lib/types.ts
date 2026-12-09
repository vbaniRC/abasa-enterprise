export type ProgramOption = {
  id: string;
  name: string;
};

export type ProgramListItem = ProgramOption & {
  description: string | null;
};

export type ProgramDetail = ProgramListItem;

export type ProgramActionResult = {
  ok: boolean;
  message: string;
};

export type CreateGroupActionResult = {
  ok: boolean;
  message: string;
};
