import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("legacy send-email route is retired and cannot send", () => {
  const route = source("app/api/send-email/route.ts");
  assert.match(route, /status: 410/);
  assert.match(route, /retired/);
  assert.doesNotMatch(route, /nodemailer/);
  assert.doesNotMatch(route, /SMTP_PASSWORD/);
  assert.doesNotMatch(route, /sendMail/);
  assert.doesNotMatch(route, /smtp\.office365\.com/);
});

pass("supported auth email flows stay on Supabase Auth", () => {
  const register = source("app/auth/register/page.tsx");
  const login = source("app/auth/login/page.tsx");
  const verify = source("app/auth/verify/page.tsx");
  assert.match(register, /supabase\.auth\.signUp/);
  assert.match(login, /resetPasswordForEmail/);
  assert.match(verify, /supabase\.auth\.resend/);
  assert.doesNotMatch(register, /\/api\/send-email/);
  assert.doesNotMatch(login, /\/api\/send-email/);
  assert.doesNotMatch(verify, /\/api\/send-email/);
});

pass("communications foundation stays manager scoped and non-sending", () => {
  const authz = source("app/dashboard/communications/_lib/authz.ts");
  const migration = source(
    "supabase/migrations/20261229240000_communications_e1_foundation_v1.sql"
  );
  assert.match(authz, /requireClubManager/);
  assert.match(migration, /private.can_manage_club/);
  assert.match(migration, /private.current_profile_club_id/);
  assert.match(migration, /immutable_sent_snapshot/);
  assert.match(migration, /append_only/);
  assert.match(migration, /recipients_locked/);
  assert.match(migration, /apply_pending_communication_events/);
  assert.match(migration, /cross_campaign_reference/);
  assert.doesNotMatch(migration, /cron\.schedule/);
  assert.doesNotMatch(migration, /delete from public.communication_messages/);
});
