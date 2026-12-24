/**
 * Shared Parents PDF and Excel column registry.
 * Address is omitted because the parents schema has no address column.
 * Children's OIB and other member identifiers are excluded.
 */

import {
  parentsExportMessages,
  type ParentsExportLocale,
} from "@/app/dashboard/parents/_lib/parents-export-i18n";

export const PARENTS_PRINT_STORAGE_KEY = "abasa.parents.print.columns.v1";
export const PARENTS_EXCEL_STORAGE_KEY = "abasa.parents.excel.columns.v1";

export const PARENTS_PRINT_COLUMN_IDS = [
  "name",
  "email",
  "phone",
  "children",
  "relationship",
  "created",
] as const;

export type ParentsPrintColumnId = (typeof PARENTS_PRINT_COLUMN_IDS)[number];

export type ParentsPrintColumn = {
  id: ParentsPrintColumnId;
  label: string;
};

export const PARENTS_PRINT_DEFAULT_COLUMNS: readonly ParentsPrintColumnId[] = [
  "name",
  "email",
  "phone",
  "children",
  "relationship",
];

export type ParentsPrintPreference = {
  order: ParentsPrintColumnId[];
  selected: ParentsPrintColumnId[];
};

export type ParentsPrintRow = {
  name: string;
  email: string;
  phone: string;
  children: string;
  relationship: string;
  created: string;
};

export function isParentsPrintColumnId(
  value: string
): value is ParentsPrintColumnId {
  return (PARENTS_PRINT_COLUMN_IDS as readonly string[]).includes(value);
}

export function parentsExportColumns(
  locale?: ParentsExportLocale | string | null
): readonly ParentsPrintColumn[] {
  const labels = parentsExportMessages(locale).columns;
  return PARENTS_PRINT_COLUMN_IDS.map((id) => ({ id, label: labels[id] }));
}

export function parentsPrintColumnLabel(
  id: ParentsPrintColumnId,
  locale?: ParentsExportLocale | string | null
): string {
  return parentsExportMessages(locale).columns[id] ?? id;
}

export function defaultParentsPrintPreference(): ParentsPrintPreference {
  return {
    order: [...PARENTS_PRINT_COLUMN_IDS],
    selected: [...PARENTS_PRINT_DEFAULT_COLUMNS],
  };
}

function uniqueAllowedColumns(values: readonly string[]): ParentsPrintColumnId[] {
  const seen = new Set<ParentsPrintColumnId>();
  const columns: ParentsPrintColumnId[] = [];
  for (const value of values) {
    const id = value.trim();
    if (!isParentsPrintColumnId(id) || seen.has(id)) continue;
    seen.add(id);
    columns.push(id);
  }
  return columns;
}

export function parseParentsPrintColumns(
  raw: string | null | undefined
): ParentsPrintColumnId[] {
  if (raw == null || raw.trim() === "") {
    return [...PARENTS_PRINT_DEFAULT_COLUMNS];
  }
  const parsed = uniqueAllowedColumns(raw.split(","));
  return parsed.length > 0 ? parsed : [...PARENTS_PRINT_DEFAULT_COLUMNS];
}

export function parseParentsExportColumns(
  values: readonly string[] | null | undefined
): ParentsPrintColumnId[] {
  if (values == null) return [...PARENTS_PRINT_DEFAULT_COLUMNS];
  return uniqueAllowedColumns(values);
}

export function serializeParentsPrintColumns(
  columns: readonly string[]
): string {
  return uniqueAllowedColumns(columns).join(",");
}

export function parentsPrintUsesLandscape(
  columns: readonly ParentsPrintColumnId[]
): boolean {
  return columns.length >= 5;
}

export function parentsPrintDateLabel(
  value: string | null | undefined
): string {
  const date = value?.trim().slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  return date;
}

export function formatParentsLinkedChildren(
  children: Array<{ firstName: string; lastName: string }>
): string {
  return children
    .map((child) => `${child.firstName} ${child.lastName}`.trim())
    .filter(Boolean)
    .join("; ");
}

export function formatParentsLinkedRelationships(
  children: Array<{ firstName: string; lastName: string; relation: string | null }>,
  labelFor: (relation: string | null) => string
): string {
  return children
    .map((child) => {
      const name = `${child.firstName} ${child.lastName}`.trim();
      const relation = labelFor(child.relation);
      return name ? `${name} (${relation})` : relation;
    })
    .filter(Boolean)
    .join("; ");
}

export function parentsPrintCell(
  row: ParentsPrintRow,
  column: ParentsPrintColumnId
): string {
  if (column === "created") return parentsPrintDateLabel(row.created);
  return row[column] ?? "";
}

export function moveParentsPrintColumn(
  order: readonly ParentsPrintColumnId[],
  id: ParentsPrintColumnId,
  direction: -1 | 1
): ParentsPrintColumnId[] {
  const next = [...order];
  const index = next.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= next.length) return next;
  const swap = next[target];
  next[target] = next[index];
  next[index] = swap;
  return next;
}

export function selectedParentsPrintColumns(
  preference: ParentsPrintPreference
): ParentsPrintColumnId[] {
  const selected = new Set(preference.selected);
  return preference.order.filter((id) => selected.has(id));
}

export function normalizeParentsPrintPreference(
  value: unknown
): ParentsPrintPreference {
  const fallback = defaultParentsPrintPreference();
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
    ...PARENTS_PRINT_COLUMN_IDS.filter((id) => !order.includes(id)),
  ];
  return {
    order: completeOrder,
    selected,
  };
}

export function readParentsColumnPreference(
  storage: Pick<Storage, "getItem"> | null | undefined,
  storageKey: string
): ParentsPrintPreference {
  if (!storage) return defaultParentsPrintPreference();
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return defaultParentsPrintPreference();
    return normalizeParentsPrintPreference(JSON.parse(raw));
  } catch {
    return defaultParentsPrintPreference();
  }
}

export function writeParentsColumnPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  storageKey: string,
  preference: ParentsPrintPreference
): void {
  if (!storage) return;
  try {
    const normalized = normalizeParentsPrintPreference(preference);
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

export function readParentsPrintPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): ParentsPrintPreference {
  return readParentsColumnPreference(storage, PARENTS_PRINT_STORAGE_KEY);
}

export function writeParentsPrintPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: ParentsPrintPreference
): void {
  writeParentsColumnPreference(storage, PARENTS_PRINT_STORAGE_KEY, preference);
}

export function readParentsExcelPreference(
  storage: Pick<Storage, "getItem"> | null | undefined
): ParentsPrintPreference {
  return readParentsColumnPreference(storage, PARENTS_EXCEL_STORAGE_KEY);
}

export function writeParentsExcelPreference(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: ParentsPrintPreference
): void {
  writeParentsColumnPreference(storage, PARENTS_EXCEL_STORAGE_KEY, preference);
}

export function browserParentsPrintStorage(): Pick<
  Storage,
  "getItem" | "setItem"
> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
