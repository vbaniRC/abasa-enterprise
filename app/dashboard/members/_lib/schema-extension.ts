/**
 * Members Schema Extension 1.1 / Import 1.2 — application compatibility gate.
 *
 * Production migration for external_code / oib / gender / address on
 * public.members is applied. This flip to true is intentional for Import 1.2
 * CRUD + types integration and owner PR review.
 *
 * IMPORT_PRODUCTION_WRITES_ENABLED remains an independent write gate and stays
 * false until a separate PR enables import persistence.
 *
 * See: docs/migrations/members-schema-extension-1-1-app-compat.md
 */

export const MEMBERS_IDENTITY_COLUMNS_ENABLED = true;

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
