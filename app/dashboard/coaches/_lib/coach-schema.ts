import "server-only";

import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import {
  interpretCoachSchema,
  type CoachSchemaInterpretation,
} from "@/app/dashboard/coaches/_lib/coach-input";

export type { CoachSchemaInterpretation };

export const COACH_DIRECTORY_RLS_CATALOG_RPC = "coach_directory_rls_catalog";
export const LOGIN_ROLE_CHANGE_RPC = "change_login_role_member_to_coach";

/**
 * Fresh column, grant, and policy-catalog probe. Never cached.
 * Policy text comes only from the live read-only catalog RPC. The repository
 * schema is never treated as production. A missing RPC keeps rlsVerified
 * false. No coach rows are selected.
 */
export async function probeCoachSchemaLive(): Promise<CoachSchemaInterpretation> {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!baseUrl || !serviceKey || !anonKey) {
    return { columnsReady: false, rlsVerified: false, identityReady: false };
  }

  try {
    getMembersAdminClient();
  } catch {
    return { columnsReady: false, rlsVerified: false, identityReady: false };
  }

  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
  };

  const [openApi, anon, catalog] = await Promise.all([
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
    fetch(`${baseUrl}/rest/v1/rpc/${COACH_DIRECTORY_RLS_CATALOG_RPC}`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      cache: "no-store",
    }).catch(() => null),
  ]);

  const openApiStatus = openApi?.status ?? 0;
  const openApiBody = openApi?.ok ? await openApi.json().catch(() => null) : null;
  const anonStatus = anon?.status ?? null;
  const policyCatalog = await readPolicyCatalog(catalog);

  if (anon && !anon.bodyUsed) {
    await anon.text().catch(() => undefined);
  }

  return interpretCoachSchema({
    openApiStatus,
    openApi: openApiBody,
    anonStatus,
    policyCatalog,
  });
}

export async function probeLoginRoleChangeReady(): Promise<boolean> {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!baseUrl || !serviceKey) {
    return false;
  }

  try {
    const openApi = await fetch(`${baseUrl}/rest/v1/`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/openapi+json",
      },
      cache: "no-store",
    });

    if (!openApi.ok) {
      return false;
    }

    const body = (await openApi.json().catch(() => null)) as
      | {
          paths?: Record<string, unknown>;
        }
      | null;

    return Boolean(body?.paths?.[`/rpc/${LOGIN_ROLE_CHANGE_RPC}`]);
  } catch {
    return false;
  }
}

async function readPolicyCatalog(
  response: Response | null
): Promise<string | null> {
  if (!response) {
    return null;
  }

  if (!response.ok) {
    await response.text().catch(() => undefined);
    return null;
  }

  const body = await response.json().catch(() => null);

  if (typeof body === "string" && body.trim()) {
    return body;
  }

  return null;
}
