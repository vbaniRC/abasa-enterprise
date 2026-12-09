import {
  ClubCard,
  ClubShell,
  EmptyClubState,
} from "@/app/dashboard/club/_components/ClubShell";
import { LogoUpload } from "@/app/dashboard/club/_components/LogoUpload";
import { getClubContext } from "@/app/dashboard/club/_lib/data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ClubLogoPage() {
  const { club, profile } = await getClubContext();

  if (!club) {
    return <EmptyClubState />;
  }

  const canManageClub =
    Boolean(profile?.is_owner) ||
    ["owner", "admin", "superadmin"].includes(profile?.role ?? "");

  return (
    <ClubShell
      title="Club logo"
      description="Upload a branded logo to Supabase Storage and attach it to this club."
      backHref="/dashboard/club"
    >
      <ClubCard
        title="Logo upload"
        description="The upload is handled in the browser and the saved public URL is verified on the server."
      >
        {canManageClub ? (
          <LogoUpload
            clubId={club.id}
            clubName={club.name}
            initialLogoUrl={club.logo_url}
          />
        ) : (
          <p className="text-sm text-content-muted">
            Only club owners and admins can upload a club logo.
          </p>
        )}
      </ClubCard>
    </ClubShell>
  );
}
