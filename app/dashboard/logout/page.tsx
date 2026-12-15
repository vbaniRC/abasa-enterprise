// (GITHUB-PUTANJA-FILE: /abasa-sport/app/logout/page.tsx)

"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { clearPasswordRecoveryAuthorization } from "@/app/auth/reset/actions";

export default function LogoutPage() {
  const router = useRouter();

  useEffect(() => {
    async function logout() {
      try {
        await clearPasswordRecoveryAuthorization();
      } catch {
        // Best-effort recovery cookie cleanup.
      }

      try {
        await fetch("/api/auth/logout", {
          method: "POST",
          credentials: "include",
        });
      } catch {
        // Best-effort logout; still send the user to login.
      }

      router.push("/auth/login");
      router.refresh();
    }

    logout();
  }, [router]);

  return (
    <main className="module-page flex min-h-screen items-center justify-center bg-background text-content">
      <p className="text-content-muted">Logging out...</p>
    </main>
  );
}
