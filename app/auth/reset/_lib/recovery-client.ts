import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/types/supabase";

/**
 * Browser client for recovery completion.
 * detectSessionInUrl is disabled so this page can exchange the PKCE code once
 * and inspect redirectType === "recovery" before allowing a password change.
 */
export function createRecoveryBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error("Supabase browser configuration is missing.");
  }

  return createBrowserClient<Database>(url, anonKey, {
    isSingleton: false,
    auth: {
      detectSessionInUrl: false,
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}
