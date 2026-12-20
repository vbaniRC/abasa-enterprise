# Members Import 1.8 general authorization

**DO NOT APPLY** `docs/migrations/members-import-1-8-club-authorization.sql` to production without a separate owner approval of that exact file.

General live import in the application stays off unless the deployment sets `ABASA_GENERAL_MEMBER_IMPORT=1`. `ABASA_MEMBER_IMPORT_EMERGENCY_STOP=1` refuses the request before the RPC. Neither variable is visible to PostgreSQL, and neither variable is a project default.

The replaced `import_members_batch` body is the installed production function. The migration adds service-role rejection, the club grant, and the emergency stop. Fingerprint, claim, insert, email collision check, and the inner `failed` result stay as installed. The unapplied 1.7 error-classification rewrite is not part of this file.

The database boundary is separate:

- `private.member_import_club_grants` authorizes exactly one club. A missing row is not authorized.
- `private.member_import_settings.emergency_stop` blocks every new import when true, including a club grant and the legacy global flag. The column is added with default true, so the first apply leaves imports stopped.
- `private.member_import_settings.writes_enabled` stays false. It is not the general-import switch.
- `public.import_members_batch` takes the club from `private.current_profile_club_id()` and rejects a `service_role` JWT.

Platform superadmins can still update profiles, including `club_id`, through the existing `profiles_update_superadmin` policy. That update does not authorize an import. The profile's club at execution time still needs its own grant, and the emergency stop still applies.

Committed member rows are not deleted by disabling a grant or turning the emergency stop on.
