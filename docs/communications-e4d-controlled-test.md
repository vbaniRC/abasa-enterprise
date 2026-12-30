# ABASA Communications E4D controlled test

This document prepares one later controlled delivery test. It does not authorise sending, gate activation, production SQL, or deployment.

## Current state

- Application gate: `COMMUNICATIONS_SENDING_ENABLED = false`
- Database gate: `communication_platform_controls.sending_enabled = false`
- Migration `supabase/migrations/20261230180000_communications_e4d_controlled_test_v1.sql` is prepared only and must not be applied without separate approval.
- No production queue job is created by this change.

## Authorised test

- Club: `8d68c250-ee1d-4f72-b2f1-474078e4a177`
- Coach: `933fc3d0-47f9-454e-a1bc-45e72c02cdb3`
- Recipient: `vesna@gkaura.com`
- Subject: `ABASA Communications E4D - Controlled Delivery Test`
- Body: the operational text in `lib/communications/e4d-controlled-test.ts`
- Selection: that coach only, with members, parents, groups, and programs empty and `includeLinkedGuardians` false
- Reply mode: `no_reply`
- Branding: off
- Attachments: none

## Isolation

`POST /api/communications/process-queue` claims up to the configured batch size and can retry unknown outcomes. The E4D path does not use that claim.

`POST /api/communications/e4d-controlled-test` requires `COMMUNICATIONS_WORKER_SECRET` and calls `claim_communication_e4d_test_job`. That claim:

- takes an advisory lock
- requires exactly one active queue job
- rechecks the authorised recipient, selection, subject, body, sender, and attachments
- persists attempt count 1 and idempotency key `e4d:controlled-delivery:v1:vesna@gkaura.com` before the provider call
- refuses a second claim

The batch claim skips only the reserved E4D job: an `e4d:` idempotency key, or the Aura message to `vesna@gkaura.com` with the controlled-test subject. Later ordinary mail to that recipient stays claimable. An ambiguous E4D outcome moves to `reconcile` and is not released for another attempt. If the provider accepted the message and completion fails, the provider id is still stored so webhooks can correlate it. Provider acceptance is not proof of delivery.

## Later configuration, not applied here

A later separately approved test still needs all of the following. None of these steps are executed by this change.

1. Apply the E4D migration.
2. Set platform sender fields to `from_address = notifications@mail.a-basa.com` and `verified_sending_domain = mail.a-basa.com`. Do not create sender rows from application code.
3. Configure `COMMUNICATIONS_WORKER_SECRET` in the environment that will call the E4D route. Do not hardcode it.
4. Keep `COMMUNICATIONS_RESEND_API_KEY` as the only communications provider key.
5. Open both sending gates only for the approved test window.
6. Create the one authorised campaign through the existing compose and confirm flow.
7. Call only `POST /api/communications/e4d-controlled-test`. Do not call the batch worker.
8. Close both gates after the single attempt, including after a timeout or unknown outcome.
9. Reconcile any unknown outcome before any further send.

## Worker request

```http
POST /api/communications/e4d-controlled-test
Authorization: Bearer <COMMUNICATIONS_WORKER_SECRET>
```

The route returns `sending_disabled` while either gate is closed.
