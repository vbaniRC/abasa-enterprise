# ABASA Membership Payments 1.0 — architecture summary

Prepared before database changes. Production apply is **not authorized**.

## Existing reusable components

| Area | Reuse |
| --- | --- |
| Clubs | `public.club` already has `country` and `club_type` (default `amateur`). No club currency, locale, or timezone columns. |
| Groups | `public.groups` and `public.members_groups`. Fees attach to existing groups. |
| Members | `public.members` identity and group membership stay unchanged. |
| Parents | Existing `parents` / `members_parents` relationships. No duplicate parent identities. |
| Authz | `requireClubManager`, `isClubManagerProfile`, `MANAGER_ROLES` (`owner`, `admin`, `superadmin`). Payments nav is already manager-only. Layout already uses `ManagerOnlyGate`. |
| Data access | Service-role admin client plus server-derived `club_id`. Production members/parents/payments RLS is enabled with zero policies. |
| UI | `ModuleShell`, existing group and member detail pages. |
| Exports | Members/Parents ExcelJS + print HTML pattern. |
| Audit style | Parent relationship audit and Safe Reset settings tables. |
| Write gates | Safe Reset / import pattern: env exact `"true"` plus DB flag default false. |

Legacy `/dashboard/payments` pages query `public.payments` from the browser client, use `/payments` routes, and allow silent edit/delete. They are replaced, not reused as the financial engine.

## Existing `public.payments` and Safe Reset

`public.payments.member_id` references `public.members(id) ON DELETE CASCADE`. The table has no `club_id`.

Members Safe Reset 1.0:

- Treats any legacy payment row as member protection.
- Requires `payments.member_id` to remain `ON DELETE CASCADE`.
- Fails closed if `public.members` has any child foreign key outside `members_parents`, `members_groups`, `training_session_members`, `payments`, `attendance`, and `notifications`.

**Preservation strategy (no Safe Reset change):**

1. Leave `public.payments` and its cascade unchanged.
2. Do not add new foreign keys from Membership Payments tables to `public.members`.
3. New charges and payments store `member_id` as a snapshot bigint plus member name, club id, and currency. Application code verifies the member belongs to the authenticated club at write time.
4. Historical financial rows survive member deletion because they are not cascaded.
5. Members Safe Reset is not modified in this release. A later compatibility review can decide whether Safe Reset should also protect members who have new-module charges.

## Required new functionality

- Club financial settings: classification, currency, timezone, confirmed VAT.
- Country VAT suggestion catalog, separate from billing. No invented rates.
- Group membership fees with effective dates.
- Highest applicable group fee. No automatic summing.
- Individual overrides with a single active override per member.
- Central billing preview and idempotent charge generation.
- Manual payment recording, allocation, overpayment credit, corrections.
- Dashboard, member/group/family views, PDF and Excel export.
- Stripe-ready and mobile-ready contracts. Stripe stays inactive.

## Proposed schema

New club-scoped tables. Amounts stored as `bigint` minor units.

- `private.membership_payments_settings` — writes default closed
- `public.club_financial_settings`
- `public.vat_reference_catalog` — verified rows only; empty until verified data is loaded
- `public.club_vat_configurations` and `public.club_vat_configuration_history`
- `public.group_membership_fees`
- `public.member_fee_overrides`
- `public.family_fee_discounts`
- `public.membership_billing_periods`
- `public.membership_charges`
- `public.membership_payments`
- `public.membership_payment_allocations`
- `public.membership_financial_corrections`
- `public.membership_financial_audit`
- `public.club_payment_provider_accounts` — Stripe mapping, unused in 1.0
- `public.payment_provider_events` — webhook idempotency, unused in 1.0

Club foreign keys use `ON DELETE RESTRICT` so club removal cannot silently erase financial history.

## Pricing priority

1. Explicit individual exemption
2. Explicit individual custom fee or explicit fee selection
3. Approved individual discount
4. Family discount
5. Highest applicable group fee
6. Missing price: review required

A missing price never becomes a zero charge. Zero is valid only when explicitly configured or approved.

Incompatible currencies or billing frequencies are flagged for review. They are not compared.

## VAT

Treatments are distinct: `VAT_APPLICABLE`, `VAT_EXEMPT`, `VAT_NOT_APPLICABLE`, `ZERO_RATED`.

Amateur suggestion: VAT not applicable. Professional suggestion: VAT applicable. Both are suggestions only and require explicit club confirmation.

If no verified country rate exists, the UI shows **VAT configuration requires confirmation**. Unverified suggested rates never produce a tax-inclusive charge.

Rounding: integer minor units, half away from zero. VAT-exclusive: `vat = round(net * rate / 100)`. VAT-inclusive: `net = round(gross * 100 / (100 + rate))`, `vat = gross - net`.

Finalized charges snapshot VAT treatment, rate, amounts, and configuration version. Later VAT changes do not recalculate historical charges.

## Security

- OWNER and ADMINISTRATOR map to existing club manager signals: `is_owner` or role `owner` / `admin` / `superadmin`.
- COACH and other roles are rejected by `requireClubManager` and the payments layout gate.
- Club identity comes from the authenticated profile, never the client.
- New tables: RLS enabled, zero policies, no anon/authenticated grants.
- Mutations require `MEMBERSHIP_PAYMENTS_WRITES_ENABLED=true` and the database writes flag. Both default closed.
- Financial audit records actor, club, action, and timestamps. Logs do not include payment notes or full financial payloads.

## Migration requirements

- File: `supabase/migrations/20261225120000_membership_payments_v1.sql`
- Prepared only. CI, Vercel, and this agent do not apply it to production.
- Isolated tests use disposable local PostgreSQL only.
- Rollback: drop the new RPCs, tables, and settings. Do not drop `public.payments` or members.

## Implementation blockers

- No verified country VAT rate catalog is present in the repository. Suggestions cannot invent rates.
- Production schema apply, write-gate enablement, Stripe credentials, merge, and deploy each require separate explicit approval.
- Live UI against production will not see the new tables until an approved migration is applied. Isolated tests cover financial writes.
