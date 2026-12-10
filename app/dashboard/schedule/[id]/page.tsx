import { redirect } from "next/navigation";

type LegacyScheduleDetailsRedirectProps = {
  params: {
    id: string;
  };
};

/**
 * Legacy singular Schedule details.
 * Active details live at /dashboard/schedules/{id}.
 * Ambiguous edit mapping is intentionally not handled here.
 */
export default function LegacyScheduleDetailsRedirectPage({
  params,
}: LegacyScheduleDetailsRedirectProps) {
  redirect(`/dashboard/schedules/${params.id}`);
}
