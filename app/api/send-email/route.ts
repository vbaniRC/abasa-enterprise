import { NextResponse } from "next/server";

/**
 * Legacy Office 365 SMTP route retired in Communications E1.
 * No repository caller was found. Auth registration and recovery stay on
 * the existing Supabase Auth path. This handler never sends email.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "GONE",
        message: "This email endpoint has been retired.",
      },
    },
    { status: 410 }
  );
}

export async function GET() {
  return POST();
}
