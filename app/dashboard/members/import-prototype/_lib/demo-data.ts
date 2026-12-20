export const SAMPLE_COLUMNS = [
  "First name",
  "Last name",
  "Member code",
  "Date of birth",
  "Email",
  "Phone",
  "Notes",
] as const;

export type SampleColumn = (typeof SAMPLE_COLUMNS)[number];

export type FieldKey =
  | "firstName"
  | "lastName"
  | "memberCode"
  | "dateOfBirth"
  | "email"
  | "phone";

export type FieldDefinition = {
  key: FieldKey;
  label: string;
  required: boolean;
};

export const MEMBER_FIELDS: FieldDefinition[] = [
  { key: "firstName", label: "First name", required: true },
  { key: "lastName", label: "Last name", required: true },
  { key: "memberCode", label: "Member code", required: true },
  { key: "dateOfBirth", label: "Date of birth", required: false },
  { key: "email", label: "Email", required: false },
  { key: "phone", label: "Phone", required: false },
];

export type ColumnMapping = Record<FieldKey, string>;

export const SUGGESTED_MAPPING: ColumnMapping = {
  firstName: "First name",
  lastName: "Last name",
  memberCode: "Member code",
  dateOfBirth: "Date of birth",
  email: "Email",
  phone: "Phone",
};

export type DemoRow = {
  id: string;
  name: string;
  memberCode: string;
  dateOfBirth: string;
  email: string;
  phone: string;
  tone: "ready" | "attention";
  note: string;
};

export type DemoDuplicate = {
  id: string;
  rowId: string;
  incomingName: string;
  incomingDetail: string;
  existingName: string;
  existingDetail: string;
  reason: string;
};

export type DuplicateDecision = "import" | "skip" | "review";

const SHARED_ROWS: DemoRow[] = [
  {
    id: "ana",
    name: "Ana Kovač",
    memberCode: "AK-2041",
    dateOfBirth: "12 Mar 2014",
    email: "ana.kovac@example.com",
    phone: "+385 91 100 2041",
    tone: "ready",
    note: "Ready",
  },
  {
    id: "luka",
    name: "Luka Horvat",
    memberCode: "LH-1988",
    dateOfBirth: "2 Nov 2013",
    email: "luka@example.com",
    phone: "+385 91 100 1988",
    tone: "ready",
    note: "Ready",
  },
  {
    id: "mia",
    name: "Mia Babić",
    memberCode: "MB-3310",
    dateOfBirth: "19 Jun 2015",
    email: "Missing",
    phone: "+385 91 100 3310",
    tone: "attention",
    note: "Email is missing",
  },
  {
    id: "ivan",
    name: "Ivan Marić",
    memberCode: "IM-7742",
    dateOfBirth: "8 Jan 2012",
    email: "ivan.maric@example.com",
    phone: "+385 91 100 7742",
    tone: "ready",
    note: "Ready",
  },
  {
    id: "petra",
    name: "Petra Novak",
    memberCode: "AK-2041",
    dateOfBirth: "25 Sep 2014",
    email: "petra.novak@example.com",
    phone: "+385 91 100 2200",
    tone: "ready",
    note: "Ready",
  },
];

const CLEAN_ROWS: DemoRow[] = SHARED_ROWS.map((row) =>
  row.id === "petra" ? { ...row, memberCode: "PN-2200" } : row
);

const SAMPLE_DUPLICATES: DemoDuplicate[] = [
  {
    id: "dup-luka",
    rowId: "luka",
    incomingName: "Luka Horvat",
    incomingDetail: "luka@example.com · LH-1988",
    existingName: "Luka Horvat",
    existingDetail: "luka@example.com · Active member",
    reason: "Same email as a member already in the sample directory",
  },
  {
    id: "dup-petra",
    rowId: "petra",
    incomingName: "Petra Novak",
    incomingDetail: "Member code AK-2041",
    existingName: "Ana Kovač",
    existingDetail: "Member code AK-2041 · Active member",
    reason: "Member code AK-2041 is already used by Ana Kovač",
  },
];

export type DemoModel = {
  columns: readonly string[];
  mapping: ColumnMapping;
  rows: DemoRow[];
  duplicates: DemoDuplicate[];
};

export function isCleanSample(fileName: string) {
  return fileName.toLowerCase().includes("clean");
}

export function buildDemo(fileName: string): DemoModel {
  const clean = isCleanSample(fileName);

  return {
    columns: SAMPLE_COLUMNS,
    mapping: { ...SUGGESTED_MAPPING },
    rows: clean ? CLEAN_ROWS.map((row) => ({ ...row })) : SHARED_ROWS.map((row) => ({ ...row })),
    duplicates: clean ? [] : SAMPLE_DUPLICATES.map((item) => ({ ...item })),
  };
}

export const SAMPLE_DIRECTORY = [
  {
    name: "Ana Kovač",
    email: "ana.kovac@example.com",
    phone: "+385 91 100 2041",
    status: "Active",
  },
  {
    name: "Luka Horvat",
    email: "luka@example.com",
    phone: "+385 91 100 1988",
    status: "Active",
  },
  {
    name: "Nora Petrić",
    email: "nora.petric@example.com",
    phone: "+385 91 100 1104",
    status: "Active",
  },
  {
    name: "Marko Šimić",
    email: "marko.simic@example.com",
    phone: "+385 91 100 1188",
    status: "Inactive",
  },
] as const;
