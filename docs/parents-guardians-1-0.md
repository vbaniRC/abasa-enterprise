# Parents & Guardians 1.0

Parents and guardians are club contacts. A parent profile is not an application login. This module does not create Auth users, send invitations, or activate ABASA Mobile.

## Architecture conflict recorded before implementation

The request says both:

- version 1.0 allows a maximum of two active parent links per child
- a child may have only one linked parent

The examples and the two-parent limit are the implemented rule. A child may have two active parents or guardians. The limit is stored as a configurable rule, default 2.

## Club scope

Each parent row belongs to one club. Search, duplicate detection, and import matching look only inside the manager's club. Matching email or phone in another club is not visible and is not merged.

`parent_identities` is reserved for a later verified identity. Clubs do not receive a global parent directory.

## Writes

Reads require a club manager and `parents.club_id`. Writes also require `PARENT_MANAGEMENT_WRITES_ENABLED=true`. Create-and-link requires the reviewed database function. Import confirmation requires the import batch table.

## Import

Parents Import is a separate workflow at `/dashboard/parents/import`. It does not change the Members Import Wizard.

Email and phone can suggest an existing parent in the same club. They do not prove identity. A supplied child code, OIB, or email that matches nobody stays unmatched until the manager selects a child from this club or skips the row. A manager must confirm the child and the parent action. A later row can reuse a parent confirmed earlier in the same import. Dry run performs no writes. A repeated file does not create a second relationship for the same child and parent.

## Privacy decisions that still need owner approval

- retention period for parent contacts and import batches
- whether a club may keep a parent contact after the last child is unlinked
- when a future mobile identity may be linked across clubs

No marketing consent is collected.
