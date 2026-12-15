# Members Import 1.4 — Safe Persistence & Parent Linking

Base: `main` @ `a443b23` (PR #48 merged).  
Branch: `cursor/members-import-1-4-safe-persistence-0a5b`.

## Phase 0 confirmed

| Check | Result |
|-------|--------|
| PR #48 | Merged (`a443b23`) |
| Identity columns | `external_code`, `oib`, `gender`, `address` on `public.members` |
| Partial unique indexes | `idx_members_club_external_code_unique`, `idx_members_club_oib_unique` |
| `members_email_key` | **Not present** in `schema.sql` / checked-in migrations. Types treat `email` as nullable, non-unique. If production still has a global unique email constraint, it is a **reported blocker** — never drop email to succeed; surface constraint errors. |
| `createMember` | Couples Auth profile resolution — **must not** be reused for bulk import |
| Parents | `public.parents` has **no `club_id`**; `members_parents` links member↔parent |
| Transactions | Multi-statement client inserts are **not** atomic; prefer dedicated RPC (draft only) modeled on `prepare_training_session_roster` |
| Write gate | `IMPORT_PRODUCTION_WRITES_ENABLED = false` — **do not flip** |

## Hard rules (all agents)

- Keep `IMPORT_PRODUCTION_WRITES_ENABLED = false`.
- No executed migrations / RLS / grants / auth / Resend / DNS / Vercel config.
- No production Supabase writes; no real workbook import.
- No Auth user creation; no invitations; no registration emails.
- No automatic member updates/merges.
- Manager-only + server-derived `club_id` on every mutating path.
- OIB stays text; mask in UI/reports; sanitize spreadsheet formulas.
- Synthetic fixtures only (no real PII in git).

## File ownership

| Agent | Owns |
|-------|------|
| 1 Persistence | `persist-members.ts` (+ tests), extend `execute.ts` / types for persist contract (gated) |
| 2 Parents | `parents.ts` (+ tests), `docs/migrations/members-import-1-4-parent-tenancy.md` (strategy; draft SQL only) |
| 3 Dupes / idempotency | `preflight-recheck.ts`, `idempotency.ts` (+ tests), `docs/migrations/members-import-1-4-bulk-rpc-draft.sql` (not applied) |
| 4 UX | `ImportConfirmStep`, `ImportResultStep`, preview summary extensions, `execution-report.ts` (+ UI contracts) |
| 5 Lead | `pipeline.ts` / `import-actions.ts` wiring, `IMPORT_1_4_INTERFACE.md`, AGENTS_INTERFACE, PR |

## Shared contracts (lock)

### Execution modes

```ts
export type ImportExecutionMode = "dry_run" | "disabled_production" | "live";
// "live" may appear in types for future, but resolveSafeMode MUST coerce to
// dry_run / disabled_production while IMPORT_PRODUCTION_WRITES_ENABLED === false.
// Never expose live as available in UI while gated.
```

### Persistable member payload (Agent 1)

```ts
export type ImportMemberPersistPayload = {
  club_id: string; // server-derived only
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  external_code: string | null; // NULL if blank (partial unique)
  oib: string | null;           // text; NULL if blank
  gender: string | null;
  address: string | null;
  active: true; // default for new imports
};
```

- Do **not** call `createMember`.
- Do **not** create Auth/profile rows.
- Empty `external_code` / `oib` → `null` (not `""`) so partial unique indexes work.
- On unique violation (OIB/code/email if present): fail the row/batch with explicit error — never strip email.

### Parent plan (Agent 2) — review-first

```ts
export type ParentLinkPlanStatus =
  | "none"
  | "review"           // ambiguous / multi-name — no auto-split
  | "deferred"         // unambiguous name; linking deferred (writes disabled)
  | "link_existing"    // reserved — not auto-selected without schema tenancy
  | "create_candidate"; // reserved — writes remain disabled this milestone

// Keep ParentImportPlan.willCreateAuthUser: false always.
```

**Tenancy recommendation (document in Agent 2 doc):**  
**Option A — add `club_id` to `public.parents` + RLS** is the safest multi-club model.  
Option B (relationship-derived only) is weaker for orphan parents / shared emails across clubs.  
Do **not** execute migrations; keep parent **writes disabled**; implement review-first planning only.

### Preflight / idempotency (Agent 3)

```ts
export type ImportRunId = string; // opaque ULID/UUID generated server-side when writes enabled

export type PreflightRecheckResult = {
  ok: boolean;
  /** Fail-closed when roster incomplete / truncated / count mismatch. */
  rosterComplete: boolean;
  blockedRows: Array<{ rowNumber: number; reason: string }>;
  /** Rows still eligible for import_as_new after server recheck. */
  eligibleRowNumbers: number[];
};
```

- Re-run duplicate classification against **fresh** club roster immediately before any future persist.
- Soft email alone ≠ identity.
- Draft RPC `import_members_batch` in docs only — atomic insert of eligible rows; returns per-row outcomes.
- Draft table `member_import_runs` for idempotency (docs only).

### Preview summary extensions (Agent 4)

Extend `ImportPreviewSummary` (additive):

```ts
{
  // existing fields retained…
  newCandidates: number;      // NEW + selected import_as_new eligible
  exactMatches: number;       // EXACT_MATCH
  needsReviewRows: number;    // NEEDS_REVIEW
  parentReviewRows: number;   // parentPlan.status === "review"
  wouldCreateMembers: number; // selected rows that would insert (dry-run count)
}
```

UI rules:
- Confirm step shows DRY-RUN badge; LIVE IMPORT control **disabled / hidden** while gate false.
- Result statuses: never label dry-run rows as actually `imported` — use `dry_run` / “Simulated”.
- Preserve duplicate XLSX report; add `execution-report.ts` for run summary (synthetic).

### Row result statuses (unchanged enum; semantics)

`imported` | `skipped` | `failed` | `needs_review` | `dry_run`  
While gated: successful new-candidate outcomes stay `dry_run` with `persisted: false`.

## Pipeline (Agent 5)

```
parse → map → validate → duplicates(+evidence) → parent plan
  → preview UI → confirm (dry-run only)
  → preflight recheck (server) → execute (gated; never persists)
  → results + optional execution report
```

## Out of scope

Enabling production writes, applying RPC/parent migrations, Auth invites, real workbook import, auto-merge/update.
