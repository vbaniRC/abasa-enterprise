# create-parent route assessment

Route: `app/api/users/create-parent/route.ts`

Reviewed while adding manual parent contacts. The route was not changed.

## What it does

- Requires a signed-in user whose profile role is `admin`, `coach`, or `superadmin`.
- Reads `email`, `password`, `full_name`, and `club_id` from the JSON body.
- Creates an Auth user with `auth.admin.createUser`.
- Inserts a `profiles` row with `role: "parent"` and the body `club_id`.
- Does not insert `public.parents` or `members_parents`.
- Does not send a separate invitation email. `email_confirm: true` confirms the Auth user immediately.

## Relation to parent contacts

The new parent directory, editor, link, and unlink actions do not import or call this route. A parent contact is not an application login. `createParentAndLink` writes nothing in this milestone.

The route cannot turn on `PARENT_MANAGEMENT_WRITES_ENABLED`, and the new actions cannot turn on Auth user creation.

## Pre-existing gap, left for a separate decision

Club managers elsewhere use `requireClubManager` (`owner`, `admin`, `superadmin`, or `is_owner`). This route also allows `coach`, and it trusts `club_id` from the request body. A caller who already has one of those roles could create a parent-role login in a club id they send. That is a login-provisioning issue, not a path the new contact workflow uses.

Changing or removing the route needs its own owner approval. This assessment is the record of why the parent-contact work leaves it in place.
