import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

import { RECOVERY_AUTH_COOKIE } from "@/app/auth/reset/_lib/password";

export async function middleware(req: NextRequest) {
  const res = NextResponse.next();

  // While a recovery grant cookie is present, keep the user on the reset flow
  // instead of treating the recovery session as a normal dashboard login.
  const recoveryGrant = req.cookies.get(RECOVERY_AUTH_COOKIE)?.value;
  const path = req.nextUrl.pathname;
  const recoveryAllowed =
    path === "/auth/reset" ||
    path === "/auth/login" ||
    path === "/auth/callback" ||
    path.startsWith("/api/auth/logout");

  if (recoveryGrant && !recoveryAllowed) {
    const resetUrl = req.nextUrl.clone();
    resetUrl.pathname = "/auth/reset";
    resetUrl.search = "";
    return NextResponse.redirect(resetUrl);
  }

  // Supabase SSR client (cookies adapter)
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name) {
          return req.cookies.get(name)?.value;
        },
        set(name, value, options) {
          res.cookies.set(name, value, options);
        },
        remove(name, options) {
          res.cookies.set(name, "", options);
        },
      },
    }
  );

  // Keep the client constructed so cookie adapters stay wired for matched routes.
  void supabase;

  return res;
}

// ⭐ MATCHER — OVO JE KLJUČ
// NE uključuje /auth/verify
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/users/:path*",
    "/club/:path*",
    "/settings/:path*",
    "/auth/login",
    "/auth/register",
    "/auth/confirm",
    "/auth/callback",
    "/auth/reset",
  ],
};
