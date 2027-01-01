import { NextResponse } from "next/server";

import { communicationsWorkerAuthorized } from "@/lib/communications/e5-send";
import { runCommunicationsQueueWorker } from "@/lib/communications/queue-worker";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request) {
  return communicationsWorkerAuthorized(request.headers.get("authorization") ?? "", {
    workerSecret: process.env.COMMUNICATIONS_WORKER_SECRET,
    cronSecret: process.env.CRON_SECRET,
  });
}

async function handle(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, code: "forbidden" }, { status: 401 });
  }

  const result = await runCommunicationsQueueWorker({
    workerId: "vercel-communications-worker",
    maxRounds: 8,
    budgetMs: 45_000,
  });

  if (!result.ok && result.code === "not_configured") {
    return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
  }
  if (!result.ok) {
    return NextResponse.json({ ok: false, code: "queue_failed" }, { status: 500 });
  }
  return NextResponse.json(result);
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
