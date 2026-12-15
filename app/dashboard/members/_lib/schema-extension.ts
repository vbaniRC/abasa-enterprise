/**
 * Members Schema Extension 1.1 — application compatibility gate.
 *
 * Production does NOT yet have external_code / oib / gender / address on
 * public.members. This flag MUST stay false until:
 *   1. The owner applies the schema migration, and
 *   2. A later PR flips this constant and enables form fields + import
 *      persistence that touch those columns.
 *
 * While false, app behaviour is identical to today: MemberForm / createMember /
 * updateMember / getMembers must not select or write the new columns; import
 * marks the four fields as schemaUnsupported; IMPORT_PRODUCTION_WRITES_ENABLED
 * remains an independent write gate (also false).
 *
 * Do not regenerate types/supabase.ts for these columns in this PR — regenerate
 * after the migration is applied.
 *
 * See: docs/migrations/members-schema-extension-1-1-app-compat.md
 */

export const MEMBERS_IDENTITY_COLUMNS_ENABLED = false;

export const MEMBERS_IDENTITY_COLUMN_FIELDS = [
  "external_code",
  "oib",
  "gender",
  "address",
] as const;

export type MembersIdentityColumnField =
  (typeof MEMBERS_IDENTITY_COLUMN_FIELDS)[number];

/**
 * Identity fields that cannot be persisted with the current production schema.
 * Empty once MEMBERS_IDENTITY_COLUMNS_ENABLED is flipped after migration.
 */
export function membersIdentityUnsupportedFields(): readonly MembersIdentityColumnField[] {
  return MEMBERS_IDENTITY_COLUMNS_ENABLED
    ? []
    : MEMBERS_IDENTITY_COLUMN_FIELDS;
}

/** Alias used by validation / contract suites. */
export const getSchemaUnsupportedIdentityFields =
  membersIdentityUnsupportedFields;
