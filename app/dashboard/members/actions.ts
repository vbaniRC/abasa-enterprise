"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "@/app/dashboard/members/_lib/schema-extension";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import { mapGender } from "@/app/dashboard/members/import/_lib/gender";
import { validateOib } from "@/app/dashboard/members/import/_lib/oib";
import type { Database } from "@/types/supabase";

type MemberInsert = Database["public"]["Tables"]["members"]["Insert"];
type MemberUpdate = Database["public"]["Tables"]["members"]["Update"];
type MembersAdminClient = ReturnType<typeof getMembersAdminClient>;

export type MemberFormState = {
  ok: boolean;
  message: string;
  fieldErrors?: Partial<Record<keyof MemberFormValues, string>>;
};

export type MemberFormValues = {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  date_of_birth: string;
  active: boolean;
  club_role: "member" | "admin";
  external_code: string;
  oib: string;
  gender: string;
  address: string;
};

const memberFormSchema = z.object({
  first_name: z.string().trim().min(1, "First name is required."),
  last_name: z.string().trim().min(1, "Last name is required."),
  email: z.string().trim().email("Enter a valid email address."),
  phone: z
    .string()
    .trim()
    .max(40, "Phone must be under 40 characters.")
    .optional()
    .transform((value) => value ?? ""),
  date_of_birth: z
    .string()
    .trim()
    .optional()
    .transform((value) => value ?? "")
    .refine((value) => !value || !Number.isNaN(Date.parse(value)), {
      message: "Enter a valid birth date.",
    }),
  active: z.coerce.boolean().default(true),
  club_role: z.enum(["member", "admin"]).default("member"),
  external_code: z
    .string()
    .trim()
    .max(64, "External code must be under 64 characters.")
    .optional()
    .transform((value) => value ?? ""),
  oib: z
    .string()
    .trim()
    .optional()
    .transform((value) => value ?? "")
    .superRefine((value, ctx) => {
      if (!value) {
        return;
      }

      const result = validateOib(value);
      if (!result.formatValid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OIB must be exactly 11 digits.",
        });
        return;
      }
      if (!result.checksumValid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OIB checksum is invalid.",
        });
      }
    })
    .transform((value) => {
      if (!value) {
        return "";
      }
      return validateOib(value).normalized ?? "";
    }),
  gender: z
    .string()
    .trim()
    .optional()
    .transform((value) => value ?? "")
    .superRefine((value, ctx) => {
      if (!value) {
        return;
      }

      if (value === "Muški" || value === "Ženski") {
        return;
      }

      const mapped = mapGender(value);
      if (!mapped.recognized || !mapped.preview || mapped.preview === "Ostalo") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Choose Muški or Ženski, or leave empty.",
        });
      }
    })
    .transform((value) => {
      if (!value) {
        return "";
      }
      if (value === "Muški" || value === "Ženski") {
        return value;
      }
      return mapGender(value).preview ?? "";
    }),
  address: z
    .string()
    .trim()
    .max(500, "Address must be under 500 characters.")
    .optional()
    .transform((value) => value ?? ""),
});

const memberIdSchema = z.coerce.number().int().positive();
type ParsedMemberFormValues = z.infer<typeof memberFormSchema>;

function getString(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value : "";
}

function parseMemberForm(formData: FormData) {
  return memberFormSchema.safeParse({
    first_name: getString(formData, "first_name"),
    last_name: getString(formData, "last_name"),
    email: getString(formData, "email"),
    phone: getString(formData, "phone"),
    date_of_birth: getString(formData, "date_of_birth"),
    active: formData.get("active") === "true",
    club_role: getString(formData, "club_role") || "member",
    external_code: getString(formData, "external_code"),
    oib: getString(formData, "oib"),
    gender: getString(formData, "gender"),
    address: getString(formData, "address"),
  });
}

function formError(error: z.ZodError<ParsedMemberFormValues>): MemberFormState {
  const flattened = error.flatten().fieldErrors;

  return {
    ok: false,
    message: "Check the highlighted fields.",
    fieldErrors: {
      first_name: flattened.first_name?.[0],
      last_name: flattened.last_name?.[0],
      email: flattened.email?.[0],
      phone: flattened.phone?.[0],
      date_of_birth: flattened.date_of_birth?.[0],
      active: flattened.active?.[0],
      club_role: flattened.club_role?.[0],
      external_code: flattened.external_code?.[0],
      oib: flattened.oib?.[0],
      gender: flattened.gender?.[0],
      address: flattened.address?.[0],
    },
  };
}

function cleanOptional(value: string) {
  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function uniqueIdentityFieldError(error: {
  code?: string;
  message?: string;
  details?: string;
}): MemberFormState | null {
  if (error.code !== "23505") {
    return null;
  }

  const blob = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();

  if (blob.includes("oib")) {
    return {
      ok: false,
      message: "A member with this OIB already exists in this club.",
      fieldErrors: {
        oib: "A member with this OIB already exists in this club.",
      },
    };
  }

  if (blob.includes("external_code")) {
    return {
      ok: false,
      message: "A member with this external code already exists in this club.",
      fieldErrors: {
        external_code:
          "A member with this external code already exists in this club.",
      },
    };
  }

  return {
    ok: false,
    message: "A member with these identity details already exists in this club.",
  };
}

function withIdentityFields<T extends MemberInsert | MemberUpdate>(
  payload: T,
  data: ParsedMemberFormValues
): T {
  if (!MEMBERS_IDENTITY_COLUMNS_ENABLED) {
    return payload;
  }

  return {
    ...payload,
    external_code: cleanOptional(data.external_code),
    oib: cleanOptional(data.oib),
    gender: cleanOptional(data.gender),
    address: cleanOptional(data.address),
  };
}

async function findAuthUserIdByEmail(
  supabase: MembersAdminClient,
  email: string
) {
  const normalizedEmail = email.trim().toLowerCase();

  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });

    if (error) {
      throw new Error(error.message);
    }

    const users = data.users as User[];
    const user = users.find(
      (candidate) => candidate.email?.toLowerCase() === normalizedEmail
    );

    if (user || users.length < 1000) {
      return user?.id ?? null;
    }
  }

  return null;
}

async function findProfileUserIdByEmail(
  supabase: MembersAdminClient,
  email: string
) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .ilike("email", email.trim().toLowerCase())
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data?.id ?? null;
}

async function resolveProfileUserId(
  supabase: MembersAdminClient,
  email: string
) {
  return (
    (await findProfileUserIdByEmail(supabase, email)) ??
    (await findAuthUserIdByEmail(supabase, email))
  );
}

async function upsertMemberProfileRole({
  supabase,
  clubId,
  userId,
  fullName,
  email,
  role,
}: {
  supabase: MembersAdminClient;
  clubId: string;
  userId: string;
  fullName: string;
  email: string;
  role: "member" | "admin";
}) {
  const { error } = await supabase.from("profiles").upsert(
    {
      id: userId,
      full_name: fullName,
      email: email.trim().toLowerCase(),
      role,
      club_id: clubId,
    },
    { onConflict: "id" }
  );

  if (error) {
    throw new Error(error.message);
  }
}

export async function createMember(
  _previousState: MemberFormState,
  formData: FormData
): Promise<MemberFormState> {
  const parsed = parseMemberForm(formData);

  if (!parsed.success) {
    return formError(parsed.error);
  }

  // Manager gate inside the action — page ManagerOnlyGate is not enough.
  const access = await requireClubManager();
  // Server-derived club only — never accept a client club_id.
  const clubId = access.clubId;

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const fullName = `${parsed.data.first_name} ${parsed.data.last_name}`.trim();
  let profileUserId: string | null = null;

  try {
    profileUserId = await resolveProfileUserId(supabase, parsed.data.email);
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Unable to verify the member user account.",
    };
  }

  if (parsed.data.club_role === "admin" && !profileUserId) {
    return {
      ok: false,
      message: "Admin rights can only be assigned to an existing user account.",
    };
  }

  const payload = withIdentityFields<MemberInsert>(
    {
      club_id: clubId,
      first_name: parsed.data.first_name,
      last_name: parsed.data.last_name,
      email: parsed.data.email,
      phone: cleanOptional(parsed.data.phone),
      date_of_birth: cleanOptional(parsed.data.date_of_birth),
      active: parsed.data.active,
    },
    parsed.data
  );

  const { error } = await supabase.from("members").insert(payload);

  if (error) {
    return (
      uniqueIdentityFieldError(error) ?? {
        ok: false,
        message: error.message,
      }
    );
  }

  if (profileUserId) {
    try {
      await upsertMemberProfileRole({
        supabase,
        clubId,
        userId: profileUserId,
        fullName,
        email: parsed.data.email,
        role: parsed.data.club_role,
      });
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to update the member club role.",
      };
    }
  }

  revalidatePath("/dashboard/members");
  redirect("/dashboard/members");
}

export async function updateMember(
  memberId: number | string,
  _previousState: MemberFormState,
  formData: FormData
): Promise<MemberFormState> {
  const parsedId = memberIdSchema.safeParse(memberId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid member ID." };
  }

  const parsed = parseMemberForm(formData);

  if (!parsed.success) {
    return formError(parsed.error);
  }

  // Manager gate inside the action — page ManagerOnlyGate is not enough.
  const access = await requireClubManager();
  // Server-derived club only — never accept a client club_id.
  const clubId = access.clubId;

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const payload = withIdentityFields<MemberUpdate>(
    {
      first_name: parsed.data.first_name,
      last_name: parsed.data.last_name,
      email: parsed.data.email,
      phone: cleanOptional(parsed.data.phone),
      date_of_birth: cleanOptional(parsed.data.date_of_birth),
      active: parsed.data.active,
    },
    parsed.data
  );

  const { error } = await supabase
    .from("members")
    .update(payload)
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (error) {
    return (
      uniqueIdentityFieldError(error) ?? {
        ok: false,
        message: error.message,
      }
    );
  }

  revalidatePath("/dashboard/members");
  revalidatePath(`/dashboard/members/${parsedId.data}`);
  redirect(`/dashboard/members/${parsedId.data}`);
}
