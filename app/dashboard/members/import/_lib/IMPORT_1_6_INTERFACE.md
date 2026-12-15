# Members Import 1.6 — Live Import Foundation

Base: `main` @ `54b46662a50dd3d6faaf32a0d853aa9e671b3705` (PR #49).  
Branch: `cursor/members-import-1-6-live-foundation-0a5b`.

## Phase 0 confirmed

| Check | Result |
|-------|--------|
| PR #49 | Merged dry-run foundation |
| Write gate | `IMPORT_PRODUCTION_WRITES_ENABLED = false` — **do not flip** |
| Production identity | `external_code`, `oib`, `gender`, `address` + club-scoped partial uniques |
| Production email | **`members_email_key` EXISTS** (owner-confirmed) — global unique on `members.email` |
| Parents | No `club_id`; first live import is **MEMBERS ONLY** — no parent writes |
| createMember | Auth-coupled — **must not** reuse for bulk import |
| CI migrations | `rls-security-tests.yml` runs **isolated** local checks when `supabase/migrations/**` changes; does not apply to production. Draft SQL stays under `docs/migrations/` until owner-approved apply. |
| Vercel | Preview/production deploys app only — no automatic Supabase migrate on merge (verified: no migrate scripts in deploy path). |

## Hard rules (all agents)

- Keep `IMPORT_PRODUCTION_WRITES_ENABLED = false`.
- No production SQL / RLS / grants / Auth / Resend / DNS / Vercel config.
- No real workbook / PII in fixtures or logs.
- No Auth users, invitations, or registration emails.
- No parent create/link.
- No automatic member merge/update.
- Manager-only + server-derived `club_id`.
- Atomic batch semantics only (explicit success or full rollback) — **not** partial-success.
- Never silently NULL email to bypass `members_email_key`.
- Never drop `members_email_key` in this PR (document only if later owner-approved).

## File ownership (worktrees)

| Agent | Branch suffix | Owns |
|-------|---------------|------|
| 1 Email | `…-a1-email-0a5b` | email disposition / contact model, types, validate/pipeline/persist payload fields, docs migration for `family_contact_email`, tests |
| 2 RPC | `…-a2-rpc-0a5b` | `docs/migrations/members-import-1-6-bulk-rpc-draft.sql`, idempotency hardening, execute/persist live-path wiring (gated), import-actions live stub |
| 3 Tests | `…-a3-tests-0a5b` | synthetic integration suite under `app/dashboard/members/import/_lib/__integration__/` or `supabase/ci/members_import_1_6/`, PASS/FAIL report artifact |
| 4 Lead | integration branch | merge worktrees, contracts, PR, CI/Bugbot |

Avoid simultaneous edits to the same file across agents. Shared types: Agent 1 owns email fields; Agent 2 extends persist/execute without rewriting Agent 1 disposition helpers.

## Shared contracts (lock)

### Email disposition (Agent 1)

```ts
export type ImportEmailDisposition =
  | "member_email"       // unique in batch + not conflicting with members_email_key strategy → members.email
  | "family_contact"     // shared across batch rows → members.family_contact_email; members.email null (explicit)
  | "review"             // ambiguous ownership → do not auto-assign either without review
  | "none";              // no source email

export type ImportMemberPersistPayload = {
  club_id: string;
  first_name: string;
  last_name: string;
  email: string | null;                 // member own email only when disposition=member_email
  family_contact_email: string | null;  // non-unique; requires draft column migration
  phone: string | null;
  date_of_birth: string | null;
  external_code: string | null;
  oib: string | null;
  gender: string | null;
  address: string | null;
  active: true;
  email_disposition: ImportEmailDisposition;
};
```

- Preserve source email string in disposition reporting — never discard without a disposition.
- Soft email still never EXACT_MATCH for duplicates.
- Parent planner remains review-only; may receive family_contact hints; **no parent writes**.

### Atomic RPC (Agent 2)

- `member_import_runs`: claim-first (`pending` → `completed` | `failed`), unique `(club_id, run_id)`.
- `import_members_batch`: SECURITY DEFINER, `search_path = ''`, `can_manage_club`, server club_id.
- **Database gate**: `private.member_import_settings.writes_enabled` default `false` (fail-closed).
  Not changeable by authenticated/anon. Direct manager RPC returns `writes_disabled` while off.
- **All-or-nothing**: any row failure rolls back the whole batch (no per-row keep-success).
- Fingerprint: server recomputes from submitted payload; reject mismatch on replay.
- Email / `family_contact_email`: lowercased on INSERT (match fingerprint + `members_email_key`).
- Stale pending: claims older than 15 minutes → `stale_pending` failed; mint new `run_id` to retry.
- Cap `p_rows` (500 default max for first release).
- Ledger: RLS enabled, zero policies (fail closed) + revoke table grants from anon/authenticated.
- App: wire future live call behind gate; while false, never RPC-insert.
- Draft SQL: `docs/migrations/members-import-1-6-bulk-rpc-draft.sql` (supersedes 1.4 draft).
- NOTES: `docs/migrations/members-import-1-6-rpc-notes.md`.
- Live app path: `invokeImportMembersBatchLive` / `executeMemberImportLiveRpc` /
  `runMemberImportLive` — user session only (not service_role); unreachable while gated.

#### SQL prerequisites (before any owner apply)

1. Identity columns + partial uniques on `members`.
2. `private.can_manage_club` / `current_profile_club_id` / `current_profile_id`.
3. Production `members_email_key` — insert email only when non-null; never strip.
4. `family_contact_email` column (Agent 1 draft) — separate prerequisite.
5. `extensions.digest` (pgcrypto).
6. Keep `IMPORT_PRODUCTION_WRITES_ENABLED = false` until after apply + **separate** owner
   enablement of `private.member_import_settings.writes_enabled`.

### Tests (Agent 3)

- Isolated Postgres only (local). Never production / restored backup / real GK AURA.
- 500 synthetic members benchmark — report measured ms.
- Cover authz, concurrency, idempotency, gate, no Auth/parent/email side effects.

## Success gates for Agent 4

- PR against `main`, write gate still false.
- Draft SQL under `docs/migrations/` only (not production-applied).
- CI + primary Vercel Preview + Bugbot clean.
- READY for owner merge review; **NOT READY** for production import enablement.
