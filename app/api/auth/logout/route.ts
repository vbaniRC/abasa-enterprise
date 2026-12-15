import { RECOVERY_AUTH_COOKIE } from "@/app/auth/reset/_lib/password";
import { withApiHandler, throwIfSupabaseError } from "@/lib/api/errors";
import { successResponse } from "@/lib/api/response";
import { createSupabaseSessionClient } from "@/lib/supabase/server";

export const POST = withApiHandler(async (request) => {
  const { client, applyCookies } = createSupabaseSessionClient(request);
  const { error } = await client.auth.signOut({ scope: "local" });

  throwIfSupabaseError(error);

  const response = applyCookies(successResponse());
  response.cookies.set({
    name: RECOVERY_AUTH_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
});
