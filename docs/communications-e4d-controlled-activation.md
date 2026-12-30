# ABASA Communications E4D controlled activation

This document prepares one later controlled delivery. It does not authorise merge, deployment, production SQL, gate activation, or email sending.

## Closed state in this change

- General application gate: `COMMUNICATIONS_SENDING_ENABLED = false`
- E4D application flag: `E4D_CONTROLLED_ACTIVATION_ENABLED = false`
- Database gate: `communication_platform_controls.sending_enabled` stays false
- Database confirm flag: `e4d_only_confirm` defaults to false
- Confirm stays limited to draft `2e3f98a5-deeb-4e70-99bd-10522705c9f9` and campaign `2b391b43-afcf-4344-a4da-ee8fa449c0d4`
- Batch worker `POST /api/communications/process-queue` stays on the general gate

## Authorised send

- Club: `8d68c250-ee1d-4f72-b2f1-474078e4a177`
- Coach: `933fc3d0-47f9-454e-a1bc-45e72c02cdb3`
- Recipient: `vesna@gkaura.com`
- Subject: `ABASA Communications E4D - Controlled Delivery Test`
- Sender: `notifications@mail.a-basa.com`
- Domain: `mail.a-basa.com`
- Idempotency key: `e4d:controlled-delivery:v1:vesna@gkaura.com`

Confirm creates exactly one message and one queue job. It does not call the provider. Only `POST /api/communications/e4d-controlled-test` may claim and send that job.

## Later activation sequence

None of these steps are executed by this change. Each production step needs its own approval.

1. Merge and deploy this change. Both application flags stay false. Confirm stays disabled. The database gate stays closed.
2. Apply migration `20261230220000_communications_e4d_controlled_activation_v1.sql`. Confirm the new flag defaults to false and `sending_enabled` is still false.
3. Set `E4D_CONTROLLED_ACTIVATION_ENABLED = true` and deploy. Leave `COMMUNICATIONS_SENDING_ENABLED = false`. Confirm becomes available only for the authorised draft. The E4D route can pass its application check. The database gate still blocks Confirm and the worker.
4. Set `e4d_only_confirm = true` while `sending_enabled` is still false. General Confirm then returns `e4d_confirm_required`.
5. Set `sending_enabled = true` for the test window only.
6. Confirm the authorised draft once. Verify one message and one queued job for `vesna@gkaura.com`, and `provider_called = false`.
7. Call `POST /api/communications/e4d-controlled-test` once with `COMMUNICATIONS_WORKER_SECRET`. Do not call the batch worker.
8. Verify provider acceptance from the returned provider message id. Provider acceptance is not delivery.
9. Verify webhook delivery for that provider message id.
10. Close every gate immediately, including after timeout, unknown outcome, or reconcile.

## Rollback sequence

1. Set `communication_platform_controls.sending_enabled = false`.
2. Set `communication_platform_controls.e4d_only_confirm = false`.
3. Set `E4D_CONTROLLED_ACTIVATION_ENABLED = false`.
4. Leave `COMMUNICATIONS_SENDING_ENABLED = false`.
5. Deploy the closed application state so Confirm is disabled again.
6. Verify the E4D route returns `sending_disabled` and the batch route returns `sending_disabled`.
7. Verify no additional job can be claimed. An expired E4D lease moves to `reconcile` and is not released for another attempt.
8. If the provider outcome is unknown, keep the job in `reconcile`. Do not retry and do not call the batch worker.
9. Reconcile the provider message id and webhook events before any later send.

## Approvals still required

- Merge of this pull request
- Production deployment of the closed change
- Production execution of the activation migration
- Opening `E4D_CONTROLLED_ACTIVATION_ENABLED`
- Opening `e4d_only_confirm`
- Opening `sending_enabled`
- Confirm sending for the authorised campaign
- One E4D worker invocation
- Immediate gate closure after the attempt
