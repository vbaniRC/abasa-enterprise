import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CalendarDaysIcon,
  EnvelopeIcon,
  PencilSquareIcon,
  PhoneIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { DeleteMemberButton } from "@/app/dashboard/members/_components/DeleteMemberButton";
import {
  MembersCard,
  MembersShell,
  StatusBadge,
} from "@/app/dashboard/members/_components/member-ui";
import { getMemberById } from "@/app/dashboard/members/_lib/actions";
import { listMemberParents } from "@/app/dashboard/members/_lib/member-parents-actions";
import { parentRelationLabel } from "@/app/dashboard/parents/_lib/parent-input";
import { getMemberPhotoViewerAccess } from "@/app/dashboard/members/_lib/photo-actions";
import { withMemberPhotoUrl } from "@/app/dashboard/members/_lib/photo-display";
import { MemberAvatar } from "@/components/member/MemberAvatar";
import { MemberPhotoUpload } from "@/components/member/MemberPhotoUpload";
import { MemberPaymentsPanel } from "@/app/dashboard/payments/_components/MemberPaymentsPanel";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

function formatDate(value: string | null) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function DetailItem({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div className="rounded-2xl border border-panel bg-panel-inset p-4">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
        {label}
      </p>
      <p className="mt-2 text-base font-semibold text-heading">{value || "-"}</p>
    </div>
  );
}

export default async function MemberDetailPage({ params }: PageProps) {
  const member = await getMemberById(params.id);

  if (!member) {
    notFound();
  }

  const [memberWithPhoto, access, linkedParents] = await Promise.all([
    withMemberPhotoUrl(member),
    getMemberPhotoViewerAccess(),
    listMemberParents(member.id),
  ]);
  const fullName = `${member.first_name} ${member.last_name}`;

  return (
    <MembersShell
      title={fullName}
      description="Review member profile details for the authenticated club."
      backHref="/dashboard/members"
      action={
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/dashboard/members/${member.id}/parents`}
            className={ui.btnSecondary}
          >
            <UserGroupIcon className="h-5 w-5" />
            Parents
          </Link>
          <Link href={`/dashboard/members/${member.id}/edit`} className={ui.btnPrimary}>
            <PencilSquareIcon className="h-5 w-5" />
            Edit member
          </Link>
        </div>
      }
    >
      <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <MembersCard>
          <div className="flex flex-col items-start gap-5 rounded-3xl border border-panel bg-panel-inset p-6">
            <MemberAvatar
              firstName={member.first_name}
              lastName={member.last_name}
              photoUrl={memberWithPhoto.photoUrl}
              size="md"
            />
            <div>
              <h2 className="text-2xl font-semibold text-heading">{fullName}</h2>
              <div className="mt-4">
                <StatusBadge status={member.status} />
              </div>
            </div>
            <div className="grid w-full gap-3 text-sm text-content-muted">
              <div className="flex items-center gap-3">
                <EnvelopeIcon className="h-5 w-5 text-accent-strong" />
                <span>{member.email || "-"}</span>
              </div>
              <div className="flex items-center gap-3">
                <PhoneIcon className="h-5 w-5 text-accent-strong" />
                <span>{member.phone || "-"}</span>
              </div>
              <div className="flex items-center gap-3">
                <CalendarDaysIcon className="h-5 w-5 text-accent-strong" />
                <span>{formatDate(member.date_of_birth)}</span>
              </div>
            </div>
          </div>
        </MembersCard>

        <MembersCard
          title="Member information"
          description="Data is scoped by member ID and the authenticated user's club."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <DetailItem label="First name" value={member.first_name} />
            <DetailItem label="Last name" value={member.last_name} />
            <DetailItem label="Email" value={member.email} />
            <DetailItem label="Phone" value={member.phone} />
            <DetailItem
              label="Birthdate"
              value={formatDate(member.date_of_birth)}
            />
            <DetailItem label="Status" value={member.status} />
            <DetailItem
              label="Created at"
              value={formatDate(member.created_at)}
            />
            <DetailItem
              label="Updated at"
              value="Not tracked in the current Supabase members schema"
            />
          </div>
          {member.external_code ||
          member.oib ||
          member.gender ||
          member.address ? (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <p className="sm:col-span-2 text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
                Identity
              </p>
              {member.external_code ? (
                <DetailItem label="External code" value={member.external_code} />
              ) : null}
              {member.oib ? <DetailItem label="OIB" value={member.oib} /> : null}
              {member.gender ? (
                <DetailItem label="Gender" value={member.gender} />
              ) : null}
              {member.address ? (
                <DetailItem label="Address" value={member.address} />
              ) : null}
            </div>
          ) : null}
        </MembersCard>
      </section>

      <MembersCard
        title="Parents & Guardians"
        description="Parent contacts linked to this member in the current club."
      >
        {linkedParents.ok === false ? (
          <p className="text-sm text-content-muted">{linkedParents.message}</p>
        ) : linkedParents.parents.length === 0 ? (
          <p className="text-sm text-content-subtle">No parents linked.</p>
        ) : (
          <ul className="space-y-3">
            {linkedParents.parents.map((parent, index) => (
              <li key={parent.parentId}>
                <p className="font-medium text-heading">
                  Parent {index + 1}: {parent.firstName} {parent.lastName}
                </p>
                <p className="text-sm text-content-muted">
                  {parentRelationLabel(parent.relation)}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4">
          <Link href={`/dashboard/members/${member.id}/parents`} className={ui.link}>
            Manage parents
          </Link>
        </p>
      </MembersCard>

      <MemberPaymentsPanel memberId={member.id} />

      <MembersCard
        title="Member photo"
        description="Private Storage images are shown with short-lived signed URLs."
      >
        <MemberPhotoUpload
          memberId={member.id}
          firstName={member.first_name}
          lastName={member.last_name}
          initialPhotoUrl={memberWithPhoto.photoUrl}
          canManagePhotos={access.canManagePhotos}
        />
      </MembersCard>

      <MembersCard
        title="Danger zone"
        description="Hard delete is blocked when the member appears on a historical training session roster. Prefer deactivation for normal administrative removal."
      >
        <DeleteMemberButton memberId={member.id} />
      </MembersCard>
    </MembersShell>
  );
}
