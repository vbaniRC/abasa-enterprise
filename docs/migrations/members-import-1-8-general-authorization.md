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

## Application window for General LIVE

`ABASA_GENERAL_MEMBER_IMPORT=1` does not authorize an import by itself. General LIVE also requires two server environment values:

- `ABASA_PRODUCTION_LIVE_IMPORT_AUTHORIZED_AT` is the trusted start. The operator sets this absolute UTC timestamp when authorizing the window. The application does not derive it from the expiry, from the client, or from the database.
- `ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT` is the existing absolute UTC expiry.

Both must match `YYYY-MM-DDTHH:mm:ss[.sss]Z`. The expiry must be later than the start, and the span must be at most 30 minutes. The server clock must be at or after the start and strictly before the expiry. A missing, invalid, not-yet-started, expired, or longer window fails closed before the RPC. Nothing in the application renews either value. Replacing them requires a new production environment change.

The legacy two-member path still uses only the expiry, and only while the remaining time is within 30 minutes. It does not become General LIVE. PostgreSQL still applies `emergency_stop`, `writes_enabled = false`, and the per-club `expires_at` independently. The import proceeds only while both the application window and the club grant are open.
