import type { ReactNode } from "react";

import { requireClubManager } from "@/app/dashboard/_lib/authz";

/**
 * Server-side gate for manager-only dashboard segments.
 * Hiding sidebar links is not sufficient — this runs before page data loads.
 */
export default async function ManagerOnlyGate({
  children,
}: {
  children: ReactNode;
}) {
  await requireClubManager();
  return children;
}
