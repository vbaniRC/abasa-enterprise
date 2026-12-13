import type { ReactNode } from "react";

import { requireClubCoach } from "@/app/dashboard/_lib/coach-gate";

export default async function CoachOnlyGate({
  children,
}: {
  children: ReactNode;
}) {
  await requireClubCoach();
  return children;
}
