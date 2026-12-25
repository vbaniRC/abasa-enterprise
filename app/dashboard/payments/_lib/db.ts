import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";

/** Untyped admin client for Membership Payments tables not yet in generated types. */
export function getPaymentsAdminClient(): SupabaseClient {
  return getMembersAdminClient() as unknown as SupabaseClient;
}

export function isMissingPaymentsSchema(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  return (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    /membership_|club_financial_settings|club_vat_configurations|does not exist|schema cache/i.test(
      message
    )
  );
}
