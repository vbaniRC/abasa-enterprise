/**
 * Members Schema Extension 1.1 — Agent 3 validation / contract tests.
 *
 * Synthetic data only. Does not apply SQL to production.
 *
 * Run:
 *   npx --yes tsx app/dashboard/members/_lib/members-schema-extension-1-1.contract.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  MEMBERS_IDENTITY_COLUMN_FIELDS,
  MEMBERS_IDENTITY_COLUMNS_ENABLED,
  getSchemaUnsupportedIdentityFields,
  membersIdentityUnsupportedFields,
} from "./schema-extension";
import {
  normalizeOibInput,
  oibChecksumValid,
  validateOib,
} from "../import/_lib/oib";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  SCHEMA_UNSUPPORTED_FIELDS,
  type MappedImportValues,
} from "../import/_lib/types";
import { validateMappedRow } from "../import/_lib/validate";
import { mapGender } from "../import/_lib/gender";

const ROOT = resolve(process.cwd());
const MIGRATION_PATH =
  "supabase/migrations/20261215140000_members_identity_fields_v1.sql";
const ACTIONS_PATH = "app/dashboard/members/actions.ts";
const MEMBER_FORM_PATH = "components/member/MemberForm.tsx";
const SUPABASE_TYPES_PATH = "types/supabase.ts";
const SCHEMA_SQL_PATH = "schema.sql";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function read(rel: string): string {
  return readFileSync(resolve(ROOT, rel), "utf8");
}

const migration = read(MIGRATION_PATH);
const actionsSrc = read(ACTIONS_PATH);
const memberFormSrc = read(MEMBER_FORM_PATH);
const supabaseTypes = read(SUPABASE_TYPES_PATH);
const schemaSql = read(SCHEMA_SQL_PATH);

const SYNTHETIC_VALID_OIB = "12345678903"; // checksum OK (ISO 7064 MOD 11,10)
const SYNTHETIC_LEADING_ZERO_OIB = "00000000001"; // checksum OK, leading zeros

pass("MEMBERS_IDENTITY_COLUMNS_ENABLED remains false", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, false);
});

pass("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

pass(
  "SCHEMA_UNSUPPORTED / flag=false still marks the four identity fields unsupported",
  () => {
    assert.deepEqual(
      [...SCHEMA_UNSUPPORTED_FIELDS].sort(),
      ["address", "external_code", "gender", "oib"].sort()
    );
    assert.deepEqual(
      [...getSchemaUnsupportedIdentityFields()].sort(),
      [...MEMBERS_IDENTITY_COLUMN_FIELDS].sort()
    );
    assert.deepEqual(
      [...membersIdentityUnsupportedFields()].sort(),
      [...SCHEMA_UNSUPPORTED_FIELDS].sort()
    );
  }
);

pass("existing members without new fields remain valid for CRUD contracts", () => {
  // Generated types still omit identity columns (pre-migration production shape).
  const membersBlock = supabaseTypes.match(
    /members:\s*\{[\s\S]*?Row:\s*\{([\s\S]*?)\}/
  );
  assert.ok(membersBlock, "members Row block present in types/supabase.ts");
  const rowBody = membersBlock![1];
  for (const col of MEMBERS_IDENTITY_COLUMN_FIELDS) {
    assert.doesNotMatch(
      rowBody,
      new RegExp(`\\b${col}\\b`),
      `types/supabase members.Row must not require ${col} yet`
    );
  }

  // create/update payloads / form fields must not reference the new columns.
  // Match identifier-like uses (payload keys, form names), not English prose
  // such as "email address".
  for (const col of ["external_code", "oib", "gender"] as const) {
    assert.doesNotMatch(
      actionsSrc,
      new RegExp(`\\b${col}\\b`),
      `members/actions.ts must not use ${col} while gate is off`
    );
    assert.doesNotMatch(
      memberFormSrc,
      new RegExp(`\\b${col}\\b`),
      `MemberForm must not surface ${col} while gate is off`
    );
  }
  assert.doesNotMatch(
    actionsSrc,
    /\baddress\s*:/,
    "members/actions.ts must not set address: while gate is off"
  );
  assert.doesNotMatch(
    memberFormSrc,
    /name=["']address["']|values\.address|\baddress\s*:/,
    "MemberForm must not bind an address field while gate is off"
  );
  assert.match(
    actionsSrc,
    /const payload: MemberInsert = \{[\s\S]*?active: parsed\.data\.active,\s*\};/,
    "createMember payload remains legacy columns only"
  );

  // Synthetic legacy member (no identity fields) validates for import preview.
  const legacyMapped: MappedImportValues = {
    external_code: null,
    first_name: "Iva",
    last_name: "Novak",
    parent_names_raw: null,
    date_of_birth: "2014-06-01",
    gender: null,
    oib: null,
    phone: null,
    address: null,
    email: "iva.novak@example.test",
    nameParse: null,
  };
  const validated = validateMappedRow(legacyMapped, {
    now: new Date(Date.UTC(2024, 5, 15)),
  });
  assert.equal(
    validated.issues.some((i) => i.severity === "error"),
    false,
    "legacy row without identity fields must not hard-fail"
  );
});

pass("valid OIB (text, 11 digits) accepted via oib helpers", () => {
  const result = validateOib(SYNTHETIC_VALID_OIB);
  assert.equal(result.empty, false);
  assert.equal(result.formatValid, true);
  assert.equal(result.checksumValid, true);
  assert.equal(result.normalized, SYNTHETIC_VALID_OIB);
  assert.equal(typeof result.normalized, "string");
  assert.equal(oibChecksumValid(SYNTHETIC_VALID_OIB), true);
});

pass("leading-zero OIB preserved as string (not coerced to number)", () => {
  const normalized = normalizeOibInput(SYNTHETIC_LEADING_ZERO_OIB);
  assert.equal(normalized, SYNTHETIC_LEADING_ZERO_OIB);
  assert.equal(typeof normalized, "string");
  assert.equal(normalized!.startsWith("0"), true);
  // Number coercion would drop leading zeros — text must keep them.
  assert.equal(Number(normalized), 1);
  assert.notEqual(String(Number(normalized)), normalized);

  const spaced = normalizeOibInput("000 000 000 01");
  assert.equal(spaced, SYNTHETIC_LEADING_ZERO_OIB);

  const validated = validateOib(SYNTHETIC_LEADING_ZERO_OIB);
  assert.equal(validated.normalized, SYNTHETIC_LEADING_ZERO_OIB);
  assert.equal(validated.formatValid, true);
  assert.equal(validated.checksumValid, true);
});

pass("invalid OIB rejected by validate helpers", () => {
  const short = validateOib("12345");
  assert.equal(short.formatValid, false);
  assert.equal(short.checksumValid, false);

  const letters = validateOib("ABCDEFGHIJK");
  assert.equal(letters.formatValid, false);

  const badChecksum = validateOib("12345678901");
  assert.equal(badChecksum.formatValid, true);
  assert.equal(badChecksum.checksumValid, false);
  assert.equal(oibChecksumValid("12345678901"), false);

  const mapped = validateMappedRow(
    {
      external_code: null,
      first_name: "Test",
      last_name: "User",
      parent_names_raw: null,
      date_of_birth: "2012-01-01",
      gender: null,
      oib: "123",
      phone: null,
      address: null,
      email: "test@example.test",
      nameParse: null,
    },
    { now: new Date(Date.UTC(2024, 5, 15)) }
  );
  assert.ok(mapped.issues.some((i) => i.code === "oib_malformed"));
});

pass("empty/null OIB allowed (foreign members)", () => {
  for (const raw of [null, undefined, "", "   "] as const) {
    const result = validateOib(raw);
    assert.equal(result.empty, true, String(raw));
    assert.equal(result.normalized, null);
  }

  const mapped = validateMappedRow(
    {
      external_code: null,
      first_name: "Foreign",
      last_name: "Athlete",
      parent_names_raw: null,
      date_of_birth: "2010-09-09",
      gender: null,
      oib: "",
      phone: null,
      address: null,
      email: "foreign@example.test",
      nameParse: null,
    },
    { now: new Date(Date.UTC(2024, 5, 15)) }
  );
  const emptyIssue = mapped.issues.find((i) => i.code === "oib_empty");
  assert.ok(emptyIssue);
  assert.equal(emptyIssue?.severity, "info");
  assert.equal(
    mapped.issues.some((i) => i.code === "oib_malformed"),
    false
  );
});

pass("gender map stays schemaUnsupported while identity gate is false", () => {
  assert.equal(mapGender("M").schemaUnsupported, true);
  assert.equal(mapGender(null).schemaUnsupported, true);
});

pass(
  "migration SQL documents club-scoped partial unique indexes (same-club vs cross-club)",
  () => {
    assert.match(
      migration,
      /create unique index if not exists members_club_external_code_uidx/
    );
    assert.match(
      migration,
      /on public\.members \(club_id, external_code\)/
    );
    assert.match(
      migration,
      /where external_code is not null\s+and length\(btrim\(external_code\)\) > 0;/s
    );

    assert.match(
      migration,
      /create unique index if not exists members_club_oib_uidx/
    );
    assert.match(migration, /on public\.members \(club_id, oib\)/);
    assert.match(
      migration,
      /where oib is not null\s+and length\(btrim\(oib\)\) > 0;/s
    );

    // OIB stored as text; null-safe digit check (not checksum).
    assert.match(
      migration,
      /check \(oib is null or oib ~ '\^\\d\{11\}\$'\)/
    );
    assert.match(migration, /add column if not exists external_code text/);
    assert.match(migration, /add column if not exists oib text/);
    assert.match(migration, /add column if not exists gender text/);
    assert.match(migration, /add column if not exists address text/);

    // Semantics encoded by partial unique on (club_id, …):
    // same club + same non-blank value → conflict; different club_id → allowed.
    assert.match(migration, /club_id, external_code/);
    assert.match(migration, /club_id, oib/);
  }
);

pass("schema.sql mirrors additive nullable identity columns + partial uniques", () => {
  assert.match(schemaSql, /external_code text/);
  assert.match(schemaSql, /\boib text/);
  assert.match(schemaSql, /gender text/);
  assert.match(schemaSql, /address text/);
  assert.match(schemaSql, /members_club_external_code_uidx/);
  assert.match(schemaSql, /members_club_oib_uidx/);
});

console.log("\nAll members-schema-extension-1-1 contract tests passed.");
