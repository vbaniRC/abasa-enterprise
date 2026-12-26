/**
 * Shared Coaches PDF and Excel column registry.
 * OIB, IBAN, and hourly compensation are excluded from every export.
 */

import {
  coachesExportMessages,
  type CoachesExportLocale,
} from "@/app/dashboard/coaches/_lib/coaches-export-i18n";

export const COACHES_PRINT_STORAGE_KEY = "abasa.coaches.print.columns.v1";
export const COACHES_EXCEL_STORAGE_KEY = "abasa.coaches.excel.columns.v1";

export const COACHES_PRINT_COLUMN_IDS = [
  "name",
  "email",
  "phone",
  "programs",
  "groups",
  "status",
] as const;

export type CoachesPrintColumnId = (typeof COACHES_PRINT_COLUMN_IDS)[number];

export type CoachesPrintColumn = {
  id: CoachesPrintColumnId;
  label: string;
};

export const COACHES_PRINT_DEFAULT_COLUMNS: readonly CoachesPrintColumnId[] = [
  "name",
  "email",
  "phone",
  "programs",
  "groups",
  "status",
];

export type CoachesPrintPreference = {
  order: CoachesPrintColumnId[];
  selected: CoachesPrintColumnId[];
};

export type CoachesPrintRow = {
  name: string;
  email: string;
  phone: string;
  programs: string;
  groups: string;
  status: string;
};

export function isCoachesPrintColumnId(
  value: string
): value is CoachesPrintColumnId {
  return (COACHES_PRINT_COLUMN_IDS as readonly string[]).includes(value);
}

export function coachesPrintColumnLabel(
  id: CoachesPrintColumnId,
  locale?: CoachesExportLocale | string | null
): string {
  return coachesExportMessages(locale).columns[id] ?? id;
}

export function defaultCoachesPrintPreference(): CoachesPrintPreference {
  return {
    order: [...COACHES_PRINT_COLUMN_IDS],
    selected: [...COACHES_PRINT_DEFAULT_COLUMNS],
  };
}

function uniqueAllowedColumns(values: readonly string[]): CoachesPrintColumnId[] {
  const seen = new Set<CoachesPrintColumnId>();
  const columns: CoachesPrintColumnId[] = [];
  for (const value of values) {
    const id = value.trim();
    if (!isCoachesPrintColumnId(id) || seen.has(id)) continue;
    seen.add(id);
    columns.push(id);
  }
  return columns;
}

export function parseCoachesPrintColumns(
  raw: string | null | undefined
): CoachesPrintColumnId[] {
  if (raw == null || raw.trim() === "") {
    return [...COACHES_PRINT_DEFAULT_COLUMNS];
  }
  const parsed = uniqueAllowedColumns(raw.split(","));
  return parsed.length > 0 ? parsed : [...COACHES_PRINT_DEFAULT_COLUMNS];
}

export function parseCoachesExportColumns(
  values: readonly string[] | null | undefined
): CoachesPrintColumnId[] {
  if (values == null) return [...COACHES_PRINT_DEFAULT_COLUMNS];
  return uniqueAllowedColumns(values);
}

export function serializeCoachesPrintColumns(
  columns: readonly string[]
): string {
  return uniqueAllowedColumns(columns).join(",");
}

export function coachesPrintUsesLandscape(
  columns: readonly CoachesPrintColumnId[]
): boolean {
  return columns.length >= 5;
}

export function coachesPrintDateLabel(
  value: string | null | undefined
): string {
  const date = value?.trim().slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  return date;
}

export function coachesPrintCell(
  row: CoachesPrintRow,
  column: CoachesPrintColumnId
): string {
  return row[column] ?? "";
}

export function moveCoachesPrintColumn(
  order: readonly CoachesPrintColumnId[],
  id: CoachesPrintColumnId,
  direction: -1 | 1
): CoachesPrintColumnId[] {
  const next = [...order];
  const index = next.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= next.length) return next;
  const swap = next[target];
  next[target] = next[index];
  next[index] = swap;
  return next;
}

export function selectedCoachesPrintColumns(
  preference: CoachesPrintPreference
): CoachesPrintColumnId[] {
  const selected = new Set(preference.selected);
  return preference.order.filter((id) => selected.has(id));
}

export function normalizeCoachesPrintPreference(
  value: unknown
): CoachesPrintPreference {
  const fallback = defaultCoachesPrintPreference();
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
    ...COACHES_PRINT_COLUMN_IDS.filter((id) => !order.includes(id)),
  ];
  return {
    order: completeOrder,
    selected,
  };
}

export function readCoachesColumnPreference(
  storage: Pick<Storage, "getItem"> | null | undefined,
  storageKey: string
): CoachesPrintPreference {
  if (!storage) return defaultCoachesPrintPreference();
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return defaultCoachesPrintPreference();
    return normalizeCoachesPrintPreference(JSON.parse(raw));
  } catch {
    return defaultCoachesPrintPreference();
  }
}

export function writeCoachesColumnPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  storageKey: string,
  preference: CoachesPrintPreference
): void {
  if (!storage) return;
  try {
    const normalized = normalizeCoachesPrintPreference(preference);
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

export function readCoachesPrintPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): CoachesPrintPreference {
  return readCoachesColumnPreference(storage, COACHES_PRINT_STORAGE_KEY);
}

export function writeCoachesPrintPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: CoachesPrintPreference
): void {
  writeCoachesColumnPreference(storage, COACHES_PRINT_STORAGE_KEY, preference);
}

export function readCoachesExcelPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): CoachesPrintPreference {
  return readCoachesColumnPreference(storage, COACHES_EXCEL_STORAGE_KEY);
}

export function writeCoachesExcelPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: CoachesPrintPreference
): void {
  writeCoachesColumnPreference(storage, COACHES_EXCEL_STORAGE_KEY, preference);
}

export function browserCoachesPrintStorage(): Pick<
  Storage,
  "getItem" | "setItem"
> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
