import { ClubCard, ClubShell } from "@/app/dashboard/club/_components/ClubShell";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import OrganizationTerminologyForm from "@/app/dashboard/settings/_components/OrganizationTerminologyForm";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function OrganizationTerminologyPage() {
  const terminology = await loadClubCoachTerminology();

  return (
    <ClubShell
      title="Organization Terminology"
      description="Choose the staff terminology shown across Coaches & Staff screens and reports."
      backHref="/dashboard/settings"
    >
      <ClubCard
        title="Staff terminology"
        description="The selected key is stored for this club only. Internal Coach records and permissions stay unchanged."
      >
        <OrganizationTerminologyForm initialTerminology={terminology} />
      </ClubCard>
    </ClubShell>
  );
}
