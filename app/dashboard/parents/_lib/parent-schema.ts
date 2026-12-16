import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";

import { interpretParentsClubSchema } from "./parent-input";

/**
 * Reads the live schema on every call. The result is not stored.
 */
export async function probeParentsClubSchemaLive(): Promise<boolean> {
  try {
    const supabase = getMembersAdminClient();
    const selected = await supabase
      .from("parents")
      .select("club_id", { head: true, count: "exact" });

    if (selected.error) {
      return false;
    }

    const typed = await supabase
      .from("parents")
      .select("id")
      .eq("club_id", "not-a-uuid")
      .limit(1);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key) {
      return false;
    }

    const response = await fetch(new URL("/rest/v1/", url), {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: "application/openapi+json",
      },
      cache: "no-store",
    });
    const body = await response.json().catch(() => null);

    return interpretParentsClubSchema({
      columnSelectable: true,
      invalidUuidCode: typed.error?.code ?? null,
      openApiStatus: response.status,
      openApi: body,
    });
  } catch {
    return false;
  }
}
