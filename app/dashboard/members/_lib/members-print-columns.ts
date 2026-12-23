/**
 * Members PDF Print 2.0 column catalog.
 * Only fields that exist on the members record and are already visible to a
 * club manager. OIB is excluded because it has no separate print permission.
 */

export const MEMBERS_PRINT_STORAGE_KEY = "abasa.members.print.columns.v1";

export const MEMBERS_PRINT_COLUMN_IDS = [
  "name",
  "email",
  "phone",
  "status",
  "joined",
  "code",
  "birthdate",
  "gender",
  "address",
] as const;

export type MembersPrintColumnId = (typeof MEMBERS_PRINT_COLUMN_IDS)[number];

export type MembersPrintColumn = {
  id: MembersPrintColumnId;
  label: string;
};

export const MEMBERS_PRINT_COLUMNS: readonly MembersPrintColumn[] = [
  { id: "name", label: "Ime i prezime" },
  { id: "email", label: "E-mail" },
  { id: "phone", label: "Telefon" },
  { id: "status", label: "Status članstva" },
  { id: "joined", label: "Datum učlanjenja" },
  { id: "code", label: "Šifra člana" },
  { id: "birthdate", label: "Datum rođenja" },
  { id: "gender", label: "Spol" },
  { id: "address", label: "Adresa" },
];

export const MEMBERS_PRINT_DEFAULT_COLUMNS: readonly MembersPrintColumnId[] = [
  "name",
  "email",
  "phone",
  "status",
];

export type MembersPrintPreference = {
  order: MembersPrintColumnId[];
  selected: MembersPrintColumnId[];
};

export type MembersPrintRow = {
  name: string;
  email: string;
  phone: string;
  status: "Active" | "Inactive";
  joined: string;
  code: string;
  birthdate: string;
  gender: string;
  address: string;
};

const COLUMN_LABELS = new Map(
  MEMBERS_PRINT_COLUMNS.map((column) => [column.id, column.label])
);

export function isMembersPrintColumnId(
  value: string
): value is MembersPrintColumnId {
  return (MEMBERS_PRINT_COLUMN_IDS as readonly string[]).includes(value);
}

export function membersPrintColumnLabel(id: MembersPrintColumnId): string {
  return COLUMN_LABELS.get(id) ?? id;
}

export function defaultMembersPrintPreference(): MembersPrintPreference {
  return {
    order: [...MEMBERS_PRINT_COLUMN_IDS],
    selected: [...MEMBERS_PRINT_DEFAULT_COLUMNS],
  };
}

function uniqueAllowedColumns(values: readonly string[]): MembersPrintColumnId[] {
  const seen = new Set<MembersPrintColumnId>();
  const columns: MembersPrintColumnId[] = [];
  for (const value of values) {
    const id = value.trim();
    if (!isMembersPrintColumnId(id) || seen.has(id)) continue;
    seen.add(id);
    columns.push(id);
  }
  return columns;
}

/**
 * Print URL columns. Missing or fully invalid values keep the Print 1.0
 * default set so an old print link still produces the previous four columns.
 */
export function parseMembersPrintColumns(
  raw: string | null | undefined
): MembersPrintColumnId[] {
  if (raw == null || raw.trim() === "") {
    return [...MEMBERS_PRINT_DEFAULT_COLUMNS];
  }
  const parsed = uniqueAllowedColumns(raw.split(","));
  return parsed.length > 0 ? parsed : [...MEMBERS_PRINT_DEFAULT_COLUMNS];
}

export function serializeMembersPrintColumns(
  columns: readonly string[]
): string {
  return uniqueAllowedColumns(columns).join(",");
}

export function membersPrintUsesLandscape(
  columns: readonly MembersPrintColumnId[]
): boolean {
  return columns.length >= 5;
}

export function membersPrintStatusLabel(
  status: "Active" | "Inactive"
): string {
  return status === "Active" ? "Aktivan" : "Neaktivan";
}

export function membersPrintDateLabel(
  value: string | null | undefined
): string {
  const date = value?.trim().slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}.`;
}

export function membersPrintCell(
  row: MembersPrintRow,
  column: MembersPrintColumnId
): string {
  if (column === "status") return membersPrintStatusLabel(row.status);
  if (column === "joined") return membersPrintDateLabel(row.joined);
  if (column === "birthdate") return membersPrintDateLabel(row.birthdate);
  return row[column] ?? "";
}

export function moveMembersPrintColumn(
  order: readonly MembersPrintColumnId[],
  id: MembersPrintColumnId,
  direction: -1 | 1
): MembersPrintColumnId[] {
  const next = [...order];
  const index = next.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= next.length) return next;
  const swap = next[target];
  next[target] = next[index];
  next[index] = swap;
  return next;
}

export function selectedMembersPrintColumns(
  preference: MembersPrintPreference
): MembersPrintColumnId[] {
  const selected = new Set(preference.selected);
  return preference.order.filter((id) => selected.has(id));
}

export function normalizeMembersPrintPreference(
  value: unknown
): MembersPrintPreference {
  const fallback = defaultMembersPrintPreference();
  if (!value || typeof value !== "object") return fallback;
  const record = value as { order?: unknown; selected?: unknown };
  const order = Array.isArray(record.order)
    ? uniqueAllowedColumns(record.order.map(String))
    : [];
  const selected = Array.isArray(record.selected)
    ? uniqueAllowedColumns(record.selected.map(String))
    : [];
  const completeOrder = [
    ...order,
    ...MEMBERS_PRINT_COLUMN_IDS.filter((id) => !order.includes(id)),
  ];
  return {
    order: completeOrder,
    selected,
  };
}

export function readMembersPrintPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): MembersPrintPreference {
  if (!storage) return defaultMembersPrintPreference();
  try {
    const raw = storage.getItem(MEMBERS_PRINT_STORAGE_KEY);
    if (!raw) return defaultMembersPrintPreference();
    return normalizeMembersPrintPreference(JSON.parse(raw));
  } catch {
    return defaultMembersPrintPreference();
  }
}

export function writeMembersPrintPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: MembersPrintPreference
): void {
  if (!storage) return;
  try {
    const normalized = normalizeMembersPrintPreference(preference);
    storage.setItem(
      MEMBERS_PRINT_STORAGE_KEY,
      JSON.stringify({
        order: normalized.order,
        selected: normalized.selected,
      })
    );
  } catch {
    // A blocked or full store must not stop the print flow.
  }
}

export function browserMembersPrintStorage(): Pick<
  Storage,
  "getItem" | "setItem"
> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export type MembersAutoPrintPlan = {
  pending: boolean;
  replacePath: string | null;
  schedule: boolean;
};

export function planMembersAutoPrint(input: {
  autoPrint: boolean;
  href: string;
  pending: boolean;
}): MembersAutoPrintPlan {
  if (!input.autoPrint) {
    return { pending: input.pending, replacePath: null, schedule: false };
  }

  const url = new URL(input.href, "https://abasa.local");
  if (url.searchParams.get("print") === "1") {
    url.searchParams.delete("print");
    return {
      pending: true,
      replacePath: `${url.pathname}${url.search}${url.hash}`,
      schedule: true,
    };
  }

  return {
    pending: input.pending,
    replacePath: null,
    schedule: input.pending,
  };
}
