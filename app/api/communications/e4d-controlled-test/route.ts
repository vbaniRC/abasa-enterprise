import { NextResponse } from "next/server";

import { runE4DControlledTestWorker } from "@/lib/communications/e4d-worker-run";

export const dynamic = "force-dynamic";

function authorized(request: Request) {
  const secret = process.env.COMMUNICATIONS_WORKER_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  return header === `Bearer ${secret}`;
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, code: "forbidden" }, { status: 401 });
  }

  const result = await runE4DControlledTestWorker();
  if (!result.ok && result.code === "not_configured") {
    return NextResponse.json(result, { status: 503 });
  }
  if (!result.ok) {
    return NextResponse.json(result, {
      status: result.code === "e4d_failed" ? 500 : 409,
    });
  }
  return NextResponse.json(result);
}
