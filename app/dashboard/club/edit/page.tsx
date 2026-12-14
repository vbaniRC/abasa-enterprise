import Link from "next/link";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { ClubInformationModal } from "@/app/dashboard/club/_components/ClubInformationModal";
import {
  ClubCard,
  ClubShell,
  EmptyClubState,
  StatusBanner,
} from "@/app/dashboard/club/_components/ClubShell";
import { updateClubAction } from "@/app/dashboard/club/_lib/actions";
import { getClubContext } from "@/app/dashboard/club/_lib/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

const fields = [
  { name: "name", label: "Club name", type: "text", required: true },
  { name: "address", label: "Address", type: "text" },
  { name: "city", label: "City", type: "text" },
  { name: "country", label: "Country", type: "text" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "email", label: "Email", type: "email" },
] as const;

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function EditClubPage({ searchParams }: PageProps) {
  const { club } = await getClubContext();

  if (!club) {
    return <EmptyClubState />;
  }

  const success = paramValue(searchParams?.success);
  const error = paramValue(searchParams?.error);

  return (
    <ClubShell
      title="Edit club"
      description="Update the single club profile shown across your dashboard."
      backHref="/dashboard/club"
      action={
        <Link href="/dashboard/club" className={ui.btnSecondary}>
          Cancel
        </Link>
      }
    >
      <ClubCard>
        <div className="mb-6">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-semibold text-heading">Club details</h2>
            <ClubInformationModal
              club={{
                name: club.name,
                club_type: club.club_type,
                address: club.address ?? club.adresa_sjedista,
                city: club.city,
                country: club.country,
                oib: club.oib,
                iban: club.iban,
                banka: club.banka,
                mbs: club.mbs,
                category: club.category,
                membership_type: club.membership_type,
                rental_type: club.rental_type,
                email: club.email ?? club.sluzbeni_email,
                phone: club.phone ?? club.sluzbeni_telefon,
                logo_url: club.logo_url,
                created_at: club.created_at,
              }}
            />
          </div>
          <p className="mt-2 text-sm leading-6 text-content-subtle">
            Required fields are validated before the server action saves
            changes.
          </p>
        </div>

        <div className="mb-6">
          <StatusBanner success={success} error={error} />
        </div>

        <form
          key={[
            club.name,
            club.address ?? "",
            club.city ?? "",
            club.country ?? "",
            club.phone ?? "",
            club.email ?? "",
          ].join("|")}
          action={updateClubAction}
          className="grid gap-5 md:grid-cols-2"
        >
          {fields.map((field) => (
            <label key={field.name} className="block">
              <span className={ui.label}>{field.label}</span>
              <input
                name={field.name}
                type={field.type}
                required={"required" in field ? field.required : false}
                defaultValue={club[field.name] ?? ""}
                className={ui.input}
              />
            </label>
          ))}

          <div className="flex items-center gap-3 md:col-span-2">
            <button type="submit" className={ui.btnPrimary}>
              Save changes
            </button>
            <Link href="/dashboard/club" className={ui.btnSecondary}>
              Back to overview
            </Link>
          </div>
        </form>
      </ClubCard>
    </ClubShell>
  );
}
