/**
 * Shared Members PDF and Excel column registry.
 * Only fields that exist on the members record and are already visible to a
 * club manager. OIB is excluded because it has no separate export permission.
 */

import {
  membersExportMessages,
  type MembersExportLocale,
} from "@/app/dashboard/members/_lib/members-export-i18n";

export const MEMBERS_PRINT_STORAGE_KEY = "abasa.members.print.columns.v1";
export const MEMBERS_EXCEL_STORAGE_KEY = "abasa.members.excel.columns.v1";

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

export function isMembersPrintColumnId(
  value: string
): value is MembersPrintColumnId {
  return (MEMBERS_PRINT_COLUMN_IDS as readonly string[]).includes(value);
}

export function membersExportColumns(
  locale?: MembersExportLocale | string | null
): readonly MembersPrintColumn[] {
  const labels = membersExportMessages(locale).columns;
  return MEMBERS_PRINT_COLUMN_IDS.map((id) => ({ id, label: labels[id] }));
}

export function membersPrintColumnLabel(
  id: MembersPrintColumnId,
  locale?: MembersExportLocale | string | null
): string {
  return membersExportMessages(locale).columns[id] ?? id;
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

/**
 * Excel export columns. An explicit empty selection stays empty so the
 * dialog and server action can reject it. Omitted columns keep the previous
 * four-column workbook.
 */
export function parseMembersExportColumns(
  values: readonly string[] | null | undefined
): MembersPrintColumnId[] {
  if (values == null) return [...MEMBERS_PRINT_DEFAULT_COLUMNS];
  return uniqueAllowedColumns(values);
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
  status: "Active" | "Inactive",
  locale?: MembersExportLocale | string | null
): string {
  const messages = membersExportMessages(locale);
  return status === "Active" ? messages.statusActive : messages.statusInactive;
}

const FEMALE_GENDER = new Set([
  "f",
  "female",
  "ž",
  "z",
  "ženski",
  "zenski",
  "žensko",
  "zensko",
]);

const MALE_GENDER = new Set([
  "m",
  "male",
  "muški",
  "muski",
  "muško",
  "musko",
]);

export function membersPrintGenderLabel(
  value: string | null | undefined,
  locale?: MembersExportLocale | string | null
): string {
  const raw = value?.trim() ?? "";
  if (!raw) return "";
  const key = raw.toLocaleLowerCase("hr");
  const messages = membersExportMessages(locale);
  if (FEMALE_GENDER.has(key)) return messages.genderFemale;
  if (MALE_GENDER.has(key)) return messages.genderMale;
  return raw;
}

export function membersPrintDateLabel(
  value: string | null | undefined
): string {
  const date = value?.trim().slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  return date;
}

export function membersPrintCell(
  row: MembersPrintRow,
  column: MembersPrintColumnId,
  locale?: MembersExportLocale | string | null
): string {
  if (column === "status") return membersPrintStatusLabel(row.status, locale);
  if (column === "gender") return membersPrintGenderLabel(row.gender, locale);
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

export function readMembersColumnPreference(
  storage: Pick<Storage, "getItem"> | null | undefined,
  storageKey: string
): MembersPrintPreference {
  if (!storage) return defaultMembersPrintPreference();
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return defaultMembersPrintPreference();
    return normalizeMembersPrintPreference(JSON.parse(raw));
  } catch {
    return defaultMembersPrintPreference();
  }
}

export function writeMembersColumnPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  storageKey: string,
  preference: MembersPrintPreference
): void {
  if (!storage) return;
  try {
    const normalized = normalizeMembersPrintPreference(preference);
    storage.setItem(
      storageKey,
      JSON.stringify({
        order: normalized.order,
        selected: normalized.selected,
      })
    );
  } catch {
    // A blocked or full store must not stop the export flow.
  }
}

export function readMembersPrintPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): MembersPrintPreference {
  return readMembersColumnPreference(storage, MEMBERS_PRINT_STORAGE_KEY);
}

export function writeMembersPrintPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: MembersPrintPreference
): void {
  writeMembersColumnPreference(storage, MEMBERS_PRINT_STORAGE_KEY, preference);
}

export function readMembersExcelPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): MembersPrintPreference {
  return readMembersColumnPreference(storage, MEMBERS_EXCEL_STORAGE_KEY);
}

export function writeMembersExcelPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: MembersPrintPreference
): void {
  writeMembersColumnPreference(storage, MEMBERS_EXCEL_STORAGE_KEY, preference);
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
