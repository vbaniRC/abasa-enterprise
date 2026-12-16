# Members & Parents Security Hardening Phase 1 — Parent access blockers (Agent 2)

Manual parent management now has a separate fail-closed gate, `PARENT_MANAGEMENT_WRITES_ENABLED`. Missing or invalid values stay disabled. Directory and search queries require a fresh check that `parents.club_id` exists; otherwise they return the prepared unavailable state and do not run an unscoped query. Create-and-link is not executed: the transactional function is only a draft in `docs/migrations/parents-create-and-link-v1-draft.sql`. The notes below are the Phase 1 record.



## Production surface (assumed)

- RLS enabled on `public.parents`, `public.members_parents`, and `public.members`
- **Zero policies** on those tables for `anon` / `authenticated`
- Browser client queries therefore return empty results / fail closed
- `public.parents` has **no `club_id`** (tenancy deferred)

## UI paths broken under zero-policy RLS

| Path | Legacy browser query | Under zero-policy RLS | Safe Phase 1 outcome |
| --- | --- | --- | --- |
| `/dashboard/parents` | `select * from parents` | Empty list | Blocked — unavailable UX; no service-role global list |
| `/dashboard/parents/[id]` | `select/update/delete parents by id` | Load hangs / no-op writes | Blocked — unavailable UX; id-only access is global |
| `/dashboard/parents/[id]/children` | parent by id + `members_parents` + global `members` search | Empty / broken | Blocked — unavailable UX |
| `/dashboard/members/[id]/parents` | client `members` + `members_parents` + global parent search/create | Empty / broken | **Partial safe slice** — list + unlink via club-scoped member join; search/create blocked |

## Implemented safe slice

Server module: `app/dashboard/members/_lib/member-parents-actions.ts`

1. `listMemberParents` — `requireClubManager`, verify `members.club_id == access.clubId` via service role, then `members_parents` ⨝ `parents` for that `member_id` only
2. `unlinkMemberParent` — same member club check, then delete the link row only. The parent write gate and a fresh `parents.club_id` check run first.
3. `linkMemberParent` — same member club check, then the parent row must have `club_id` equal to the session club. No create. No global search. The write gate and schema check run first.

UI: `app/dashboard/members/[id]/parents/page.tsx` loads via the list action; unlink uses the server action. Add/search/create UI is replaced with an explicit unavailable message.

## Blockers (schema / product decisions required)

### B1 — Club parent directory (`/dashboard/parents`)

Listing or searching parents for a club requires either:

- `parents.club_id` (or equivalent tenant key), **or**
- a join-only directory design (distinct parents reachable only through `members_parents` → club members)

Until one is chosen, do **not** restore `select * from parents` (including via service role).

### B2 — Create parent + link

Inserting into `public.parents` without a tenant key creates globally shared orphan rows. Creating Auth users / invitations is out of scope. **Do not implement create in Phase 1.**

### B3 — Global parent search (name / email / phone)

Any `parents` filter without club scope leaks cross-club contacts. Club-scoped search depends on B1.

### B4 — Parent edit / delete by bare id

`/dashboard/parents/[id]` cannot safely load or mutate a parent without proving club relationship (B1 join or `club_id`).

### B5 — Parent → children page

Starting from `parent_id` alone cannot prove club ownership without B1. Member search on that page was also global and unsafe.

## Explicit non-goals for this agent

- Do not add `club_id` to `parents`
- Do not modify RLS / GRANTs / migrations
- Do not expose global parent search or directory via service role
