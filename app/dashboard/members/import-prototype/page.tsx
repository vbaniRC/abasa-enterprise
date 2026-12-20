import type { Metadata } from "next";

import { ImportPrototypePage } from "@/app/dashboard/members/import-prototype/_components/ImportPrototypePage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Import members practice",
};

/**
 * Isolated practice screen. It renders local sample state only.
 * It does not call the members import engine or Supabase.
 */
export default function ImportPrototypeRoute() {
  return <ImportPrototypePage />;
}
