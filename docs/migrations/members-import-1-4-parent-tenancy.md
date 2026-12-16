# Members Import 1.4 — Parent tenancy strategy

**PREPARED FOR OWNER REVIEW — DO NOT EXECUTE MIGRATIONS**

The executable parent-club migration is now prepared separately as `supabase/migrations/20261216220000_parents_club_id_v1.sql`, with runbook `docs/migrations/parents-club-id-v1.md`. It is not applied to production. This document and the commented draft below stay reference material. Members Import still does not write parents.

Parent rows today have **no `club_id`**. Import 1.4 keeps parent **writes disabled** and only plans (`none` / `deferred` / `review`). This document recommends how to make future `link_existing` / `create_candidate` paths multi-club safe.

Related:

- Interface: `app/dashboard/members/import/_lib/IMPORT_1_4_INTERFACE.md`
- Planning (no writes): `app/dashboard/members/import/_lib/parents.ts`
- Join-scoped UI slice: `app/dashboard/members/_lib/member-parents-actions.ts`
- Zero-policy RLS lock: `docs/security/members-parents-rls-zero-policy.md`
- Phase 1 blockers: `docs/security/members-parents-security-phase1-parent-blockers.md`
- Draft SQL (not under applied migrations): `docs/migrations/members-import-1-4-parent-club-id-draft.sql`

## Current schema (confirmed)

```text
public.parents(
  id, first_name, last_name, email, phone, created_at
)  -- NO club_id

public.members_parents(
  member_id → members.id,
  parent_id → parents.id,
  relation,
  created_at
)  PK (member_id, parent_id)
```

RLS is enabled on `parents` / `members_parents` / `members` with **zero policies**. App access is service_role + application club checks. Authenticated clients must not regain `USING (true)` policies.

## Recommendation: Option A (add `club_id` + keep zero-policy RLS)

**Choose Option A** before enabling any import parent auto-write (`link_existing` / `create_candidate`).

| | Option A — `parents.club_id` | Option B — relationship-derived only |
| --- | --- | --- |
| Tenant key | Explicit `parents.club_id NOT NULL` | Infer club via `members_parents` → `members.club_id` |
| Orphan parents | Prevented (insert requires club) | Orphans have no club; hard to list/delete safely |
| Shared email across clubs | Separate parent rows per club (safe) | Same global parent row can link into multiple clubs |
| Directory / search | Filter `WHERE club_id = :club` | Distinct parents reachable only through club members |
| Import auto-create | Server-derived `club_id` on insert | Must invent join tenancy without a row key |
| Complexity | One migration + backfill + app writers | Ongoing join proofs; weaker for create/edit |

Option B matches today’s safe UI slice (`listMemberParents` / join-scoped `linkMemberParent`) but **does not** unlock create, global club directory, or import `create_candidate` without risking cross-club contact leakage.

### Why Option A is safer for multi-club

1. **Create path**: inserting `parents` without a tenant key creates globally shared orphans (Phase 1 blocker B2).
2. **Search / directory**: name/email filters without club scope leak contacts across clubs (B3).
3. **Import**: reserved statuses must not auto-select until inserts are club-keyed and managers cannot write another club’s parents.
4. **Orphans / cleanup**: relationship-only tenancy cannot scope a parent that lost all `members_parents` links.

Option B remains acceptable **only** for read/unlink of already-linked parents (current Phase 1 slice) until Option A ships.

## Required schema (Option A — draft only)

The commented draft remains `docs/migrations/members-import-1-4-parent-club-id-draft.sql`. The prepared, still-unapplied migration is `supabase/migrations/20261216220000_parents_club_id_v1.sql`.

1. `ALTER TABLE public.parents ADD COLUMN club_id uuid REFERENCES public.club(id);`
2. Backfill (see below).
3. `ALTER TABLE public.parents ALTER COLUMN club_id SET NOT NULL;`
4. Index: `CREATE INDEX … ON public.parents (club_id);`
5. Optional partial unique for non-blank email within club (product decision — do not assume global email uniqueness).
6. Keep RLS enabled + **zero policies** (no authenticated `USING (true)`). Continue service_role + app `requireClubManager` / server-derived `club_id`.

### RLS / grants posture

| Surface | Posture after Option A |
| --- | --- |
| RLS on `parents` | Stay **enabled**, **zero policies** (fail closed for JWT) |
| FORCE RLS | Off (match members) |
| GRANTs | No new authenticated table grants for write paths |
| App writes | Manager-only; `club_id` from session, never from client body |
| Import | Still gated by `IMPORT_PRODUCTION_WRITES_ENABLED = false` until a later milestone explicitly enables parent persistence |

Do **not** add club-scoped JWT policies in the same change unless a separate security review flips the zero-policy lock. Tenancy via `club_id` primarily hardens **service_role application code**, not PostgREST anonymous access.

## Backfill rules

Parents may already be linked to members in one or more clubs (or none).

| Case | Rule |
| --- | --- |
| Linked to members in **exactly one** club | Set `club_id` to that club |
| Linked to members in **multiple** clubs | **Do not** assign a single club silently — duplicate the parent row per club and remount `members_parents` links (see cross-club rules) |
| **Orphan** (no `members_parents` rows) | Quarantine: leave `club_id` NULL until owner assigns or deletes; block `NOT NULL` until resolved, **or** soft-delete orphans in a reviewed script |

Suggested backfill sketch (owner-run; also in draft SQL file):

```sql
-- Single-club parents only (safe automatic path).
UPDATE public.parents p
SET club_id = sub.club_id
FROM (
  SELECT mp.parent_id, MIN(m.club_id) AS club_id
  FROM public.members_parents mp
  JOIN public.members m ON m.id = mp.member_id
  GROUP BY mp.parent_id
  HAVING COUNT(DISTINCT m.club_id) = 1
) AS sub
WHERE p.id = sub.parent_id
  AND p.club_id IS NULL;
```

Multi-club parents require an explicit split script (copy parent per club, rewrite FKs). Do not collapse to one club.

## Cross-club rules

1. **No shared parent row across clubs** after Option A. A person who is a contact in Club X and Club Y becomes two `parents` rows (one per `club_id`).
2. **Import must not** match `parents` by email/name across clubs — lookup is always `club_id = server club`.
3. **Linking** (`members_parents`): member’s `club_id` must equal parent’s `club_id`. Reject cross-club links in app code (and optionally a DB trigger / CHECK via join assertion in RPC).
4. **Shared email** across import rows still must **not** imply member deduplication; under Option A it may only suggest same-club parent reuse after human review.
5. Reserved plan statuses:
   - `link_existing` — only after same-club parent identity is proven (future).
   - `create_candidate` — only with server-derived `club_id`; never Auth/invite.

## Import 1.4 behaviour (unchanged gate)

| Rule | Status |
| --- | --- |
| `willCreateAuthUser` | Always `false` |
| Auto-split multi-name cells | Never |
| Auto statuses | `none` / `deferred` / `review` only |
| `link_existing` / `create_candidate` | Documented in notes; **not** auto-selected |
| Parent table writes | Disabled |
| Auth / invitations / emails | Out of scope |

## Rollback

Owner-applied only (not an auto-migration). High-level:

1. Stop any app writers that require `parents.club_id`.
2. Drop optional unique indexes on `(club_id, email)`.
3. Drop `club_id` column (after confirming no NOT NULL / FK dependents beyond `club`).
4. Restore join-only tenancy in app code if needed.

See draft SQL file for commented rollback statements.

## Explicit non-goals for this document / milestone

- Do **not** execute or merge executable migrations that alter production `parents`.
- Do **not** flip `IMPORT_PRODUCTION_WRITES_ENABLED`.
- Do **not** create Auth users or send parent invitations.
- Do **not** reintroduce authenticated `USING (true)` policies on parents tables.

## Unresolved prerequisites (before enabling parent writes)

1. Owner approval of Option A schema + backfill for multi-club / orphan parents.
2. App writers updated: create/link/search enforce `parents.club_id == access.clubId`.
3. Import persist path explicitly enables parent writes in a later milestone (still no Auth).
4. Product decision on per-club email uniqueness vs advisory contact matching.
5. Confirm production still has zero policies on `parents` / `members_parents` before any RLS experiment.
