# Members Import 1.8 general authorization

**DO NOT APPLY to production without a separate owner approval of the exact SQL.**

The application can build a general club import and call `import_members_batch`.
The database function still refuses while `private.member_import_settings.writes_enabled`
is false. That flag remains the emergency kill switch. Members Import 1.8 does not
set it to true.

General live import in the application is also off unless the deployment sets
`ABASA_GENERAL_MEMBER_IMPORT=1`. `ABASA_MEMBER_IMPORT_EMERGENCY_STOP=1` refuses
the request before the RPC. Neither variable is a project default.

A future, separately approved migration may replace the global boolean with a
club-scoped check. Until that SQL is approved and applied, a general import that
passes the application checks still stops at the closed database gate and does
not insert members.
