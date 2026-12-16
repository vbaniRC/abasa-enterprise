# Coach contact and coach login assessment

Reviewed while adding club-scoped coach contacts. None of the routes below were changed.

Coach staff contacts live in `public.coaches`. A login is a separate `auth.users` row plus `profiles.role = 'coach'`. This milestone inserts and edits only the contact columns `first_name`, `last_name`, `email`, `phone`, and `active`. New contacts set `profile_id` to null. The contact actions do not call `app/api/users/create-coach/route.ts`, `app/api/users/create/route.ts`, or Club Roles `addCoachAction`.

`COACH_MANAGEMENT_WRITES_ENABLED` defaults off. Only the exact string `true` enables the application gate. Writes also require a fresh schema probe whose RLS catalog is unset in this change, so production writes stay fail-closed even if that variable is later set without a separate RLS verification.

## Production verification limit

Read-only OpenAPI for `public.coaches` shows required `club_id`, `first_name`, `last_name`, `email`, and `active`, with nullable `phone` and `profile_id`. An anonymous request to `/rest/v1/coaches` returned 401. Policy text and GRANT rows were not queried. Repository `schema.sql` is not treated as production. Because that catalog was not verified, `probeCoachSchemaLive` keeps `rlsVerified` false and contact mutations refuse to write.

## Existing auth findings, left for a separate decision

These are pre-existing and were not expanded.

A. `app/api/users/create-coach/route.ts` accepts `club_id` from the request body, then calls `auth.admin.createUser` and inserts a profile with role `coach`. It does not insert `public.coaches`.

B. `app/api/users/create/route.ts` accepts a caller-selected role, including `coach`, and an optional body `club_id`.

C. Club Roles `addCoachAction` looks up an Auth user by email with the service role and upserts that profile to role `coach` and the caller's club. It can retarget an existing profile, including one that already belongs to another club or an owner.

D. The previous coach editor sent the whole loaded row, including `club_id` and `profile_id`, through the browser client. That editor is replaced by a contact form that submits only name, email, phone, and active status. The old Auth routes above are unchanged.

Changing those routes needs its own owner approval. This document is the record of why contact management does not use them.

## Future milestone: owner and coach

A club owner must eventually be able to act as both owner and coach without losing Manager Workspace access. This change does not implement that. `requireClubCoach` still requires role exactly `coach` and still redirects managers. Role precedence, coaching permissions, and My Training Sessions are unchanged. Session assignment stays a separate milestone.
