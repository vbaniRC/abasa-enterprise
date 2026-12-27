import { MemberAvatar } from "@/components/member/MemberAvatar";
import {
  coachActivityLabel,
  loginLinkLabel,
  memberLinkLabel,
} from "@/app/dashboard/coaches/_lib/coach-identity";

function StatusChip({ children }: { children: string }) {
  return (
    <span className="inline-flex max-w-full rounded-full border border-panel bg-panel-inset px-2.5 py-1 text-xs font-medium text-content">
      {children}
    </span>
  );
}

export function CoachProfileHeader({
  firstName,
  lastName,
  photoUrl,
  photoSource,
  active,
  linkedMember,
  linkedLogin,
}: {
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  photoSource: "coach" | "member" | "none";
  active: boolean;
  linkedMember: boolean;
  linkedLogin: boolean;
}) {
  const fullName = `${firstName} ${lastName}`.trim() || "Coach";

  return (
    <section
      aria-labelledby="coach-profile-heading"
      className="module-card rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8"
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <MemberAvatar
          firstName={firstName}
          lastName={lastName}
          photoUrl={photoUrl}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
            Coach identity
          </p>
          <h2
            id="coach-profile-heading"
            className="mt-2 break-words text-2xl font-semibold text-heading sm:text-3xl"
          >
            {fullName}
          </h2>
          <div className="mt-4 flex flex-wrap gap-1.5">
            <StatusChip>{coachActivityLabel(active)}</StatusChip>
            <StatusChip>{memberLinkLabel(linkedMember)}</StatusChip>
            <StatusChip>{loginLinkLabel(linkedLogin)}</StatusChip>
          </div>
          <p className="mt-3 text-sm text-content-muted">
            {photoSource === "member"
              ? "Showing the linked member photo"
              : photoUrl
                ? "Current coach photo"
                : "No photograph. Neutral avatar fallback is shown."}
          </p>
        </div>
      </div>
    </section>
  );
}
