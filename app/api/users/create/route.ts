import { requireProfileRole, requireUser } from "@/lib/api/auth";
import { throwIfSupabaseError, withApiHandler } from "@/lib/api/errors";
import { successResponse } from "@/lib/api/response";
import { genericUserCreateSchema } from "@/lib/api/schemas";
import { parseJsonBody } from "@/lib/api/validation";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const POST = withApiHandler(async (request) => {
  const { email, password, full_name, role, club_id } = await parseJsonBody(
    request,
    genericUserCreateSchema
  );
  const user = await requireUser(request);
  const supabase = createSupabaseAdminClient();

  await requireProfileRole(supabase, user.id, ["admin", "superadmin"]);

  const { data: newUser, error: createError } =
    await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  throwIfSupabaseError(createError);

  const profileRow = {
    id: newUser.user.id,
    full_name,
    role,
    club_id: club_id ?? null,
    ...(role === "coach" ? { coach_access: true } : {}),
  };

  let { error: profileInsertError } = await supabase
    .from("profiles")
    .insert(profileRow);

  if (
    profileInsertError &&
    role === "coach" &&
    /coach_access/i.test(profileInsertError.message)
  ) {
    const retry = await supabase.from("profiles").insert({
      id: newUser.user.id,
      full_name,
      role,
      club_id: club_id ?? null,
    });
    profileInsertError = retry.error;
  }

  throwIfSupabaseError(profileInsertError);

  return successResponse({ user: newUser.user });
});
