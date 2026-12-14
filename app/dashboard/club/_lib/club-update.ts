import { z } from "zod";

export type ClubInformationData = {
  name: string;
  club_type: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  oib: string | null;
  iban: string | null;
  banka: string | null;
  mbs: string | null;
  category: string | null;
  membership_type: string | null;
  rental_type: string | null;
  email: string | null;
  phone: string | null;
  logo_url: string | null;
  created_at: string | null;
};

const optionalText = z
  .string()
  .trim()
  .max(180, "Keep this field under 180 characters.")
  .transform((value) => (value.length > 0 ? value : null));

const optionalEmail = optionalText.refine(
  (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
  "Enter a valid email address."
);

const optionalOib = optionalText.refine(
  (value) => !value || /^\d{11}$/.test(value),
  "OIB must be exactly 11 digits."
);

const optionalIban = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .max(34, "IBAN must be 34 characters or fewer.")
      .transform((value) => (value.length > 0 ? value : null))
      .refine(
        (value) => !value || /^[A-Z]{2}[0-9A-Z]+$/.test(value),
        "Enter a valid IBAN."
      )
  );

/** Fields already editable on the Edit Club page form. */
export const clubCoreUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Club name must be at least 2 characters.")
    .max(120, "Club name must be under 120 characters."),
  address: optionalText,
  city: optionalText,
  country: optionalText,
  phone: optionalText,
  email: optionalEmail,
});

/**
 * Extended club information fields that already exist on public.club.
 * No migrations — only columns present in schema.sql / Database types.
 */
export const clubInformationUpdateSchema = clubCoreUpdateSchema.extend({
  club_type: optionalText,
  category: optionalText,
  membership_type: optionalText,
  rental_type: optionalText,
  oib: optionalOib,
  mbs: optionalText,
  banka: optionalText,
  iban: optionalIban,
});

export type ClubCoreUpdateInput = z.infer<typeof clubCoreUpdateSchema>;
export type ClubInformationUpdateInput = z.infer<
  typeof clubInformationUpdateSchema
>;

export function coreUpdateToRow(data: ClubCoreUpdateInput) {
  return {
    name: data.name,
    adresa_sjedista: data.address,
    city: data.city,
    country: data.country,
    sluzbeni_telefon: data.phone,
    sluzbeni_email: data.email,
  };
}

export function informationUpdateToRow(data: ClubInformationUpdateInput) {
  return {
    ...coreUpdateToRow(data),
    club_type: data.club_type,
    category: data.category,
    membership_type: data.membership_type,
    rental_type: data.rental_type,
    oib: data.oib,
    mbs: data.mbs,
    banka: data.banka,
    iban: data.iban,
  };
}

export function toClubInformationData(input: {
  name: string;
  club_type: string | null;
  address?: string | null;
  adresa_sjedista?: string | null;
  city: string | null;
  country: string | null;
  oib: string | null;
  iban: string | null;
  banka: string | null;
  mbs: string | null;
  category: string | null;
  membership_type: string | null;
  rental_type: string | null;
  email?: string | null;
  sluzbeni_email?: string | null;
  phone?: string | null;
  sluzbeni_telefon?: string | null;
  logo_url: string | null;
  created_at: string | null;
}): ClubInformationData {
  return {
    name: input.name,
    club_type: input.club_type,
    address: input.address ?? input.adresa_sjedista ?? null,
    city: input.city,
    country: input.country,
    oib: input.oib,
    iban: input.iban,
    banka: input.banka,
    mbs: input.mbs,
    category: input.category,
    membership_type: input.membership_type,
    rental_type: input.rental_type,
    email: input.email ?? input.sluzbeni_email ?? null,
    phone: input.phone ?? input.sluzbeni_telefon ?? null,
    logo_url: input.logo_url,
    created_at: input.created_at,
  };
}

/** Build modal payload from a successful update row without stale aliases. */
export function clubInformationFromUpdateRow(
  row: ReturnType<typeof informationUpdateToRow>,
  preserved: { logo_url: string | null; created_at: string | null }
): ClubInformationData {
  return toClubInformationData({
    name: row.name,
    club_type: row.club_type,
    address: row.adresa_sjedista,
    city: row.city,
    country: row.country,
    oib: row.oib,
    iban: row.iban,
    banka: row.banka,
    mbs: row.mbs,
    category: row.category,
    membership_type: row.membership_type,
    rental_type: row.rental_type,
    email: row.sluzbeni_email,
    phone: row.sluzbeni_telefon,
    logo_url: preserved.logo_url,
    created_at: preserved.created_at,
  });
}
