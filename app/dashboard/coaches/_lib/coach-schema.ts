import "server-only";

import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import {
  interpretCoachSchema,
  type CoachSchemaInterpretation,
} from "@/app/dashboard/coaches/_lib/coach-input";

export type { CoachSchemaInterpretation };

/**
 * Fresh column and grant probe. Never cached.
 * Policy text is not read here. rlsVerified stays false until a separately
 * approved catalog check supplies it. No coach rows are selected.
 */
export async function probeCoachSchemaLive(): Promise<CoachSchemaInterpretation> {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!baseUrl || !serviceKey || !anonKey) {
    return { columnsReady: false, rlsVerified: false };
  }

  try {
    getMembersAdminClient();
  } catch {
    return { columnsReady: false, rlsVerified: false };
  }

  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
  };

  const [openApi, anon] = await Promise.all([
    fetch(`${baseUrl}/rest/v1/`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/openapi+json",
      },
      cache: "no-store",
    }).catch(() => null),
    fetch(`${baseUrl}/rest/v1/coaches?select=id&limit=0`, {
      headers,
      cache: "no-store",
    }).catch(() => null),
  ]);

  const openApiStatus = openApi?.status ?? 0;
  const openApiBody = openApi?.ok ? await openApi.json().catch(() => null) : null;
  const anonStatus = anon?.status ?? null;

  if (anon && !anon.bodyUsed) {
    await anon.text().catch(() => undefined);
  }

  return interpretCoachSchema({
    openApiStatus,
    openApi: openApiBody,
    anonStatus,
    policyCatalog: null,
  });
}
