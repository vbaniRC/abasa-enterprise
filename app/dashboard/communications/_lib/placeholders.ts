export const COMMUNICATION_PLACEHOLDERS = [
  "club_name",
  "member_first_name",
  "member_last_name",
  "parent_first_name",
  "parent_last_name",
] as const;

export type CommunicationPlaceholder = (typeof COMMUNICATION_PLACEHOLDERS)[number];

export const SAMPLE_PREVIEW_VALUES: Record<
  Exclude<CommunicationPlaceholder, "club_name">,
  string
> = {
  member_first_name: "Ana",
  member_last_name: "Sample",
  parent_first_name: "Ivana",
  parent_last_name: "Sample",
};

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;
const ALLOWED = new Set<string>(COMMUNICATION_PLACEHOLDERS);

export function findUnknownPlaceholders(value: string) {
  const unknown = new Set<string>();
  const source = String(value ?? "");
  const matches = Array.from(source.matchAll(PLACEHOLDER_PATTERN));
  for (const match of matches) {
    const key = match[1].trim();
    if (!ALLOWED.has(key)) {
      unknown.add(key);
    }
  }
  return Array.from(unknown);
}

export function renderPreviewPlaceholders(
  value: string,
  clubName: string
) {
  return String(value ?? "").replace(PLACEHOLDER_PATTERN, (full, rawKey: string) => {
    const key = rawKey.trim();
    if (key === "club_name") {
      return clubName;
    }
    if (Object.prototype.hasOwnProperty.call(SAMPLE_PREVIEW_VALUES, key)) {
      const sample = SAMPLE_PREVIEW_VALUES[key as keyof typeof SAMPLE_PREVIEW_VALUES];
      return typeof sample === "string" ? sample : full;
    }
    return full;
  });
}
