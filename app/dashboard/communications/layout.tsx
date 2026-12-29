import type { ReactNode } from "react";

import ManagerOnlyGate from "@/app/dashboard/_components/ManagerOnlyGate";

export default function Layout({ children }: { children: ReactNode }) {
  return <ManagerOnlyGate>{children}</ManagerOnlyGate>;
}
