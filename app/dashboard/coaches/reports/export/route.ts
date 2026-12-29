import { NextResponse } from "next/server";

import {
  allowsClubManagerAccess,
} from "@/app/dashboard/_lib/authz-shared";
import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import { buildCoachReportDocument } from "@/app/dashboard/coaches/_lib/coach-reports-actions";
import { coachReportFilename } from "@/app/dashboard/coaches/_lib/coach-reports";
import { buildCoachReportPdf } from "@/app/dashboard/coaches/_lib/coach-reports-pdf";
import { buildCoachReportWorkbook } from "@/app/dashboard/coaches/_lib/coach-reports-excel";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function param(url: URL, key: string) {
  return url.searchParams.get(key) ?? undefined;
}

export async function GET(request: Request) {
  const supabase = getMembersAuthClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in again to export reports." },
      {
        status: 401,
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  }

  const access = await getDashboardAccess();
  if (!allowsClubManagerAccess(access) || !access.clubId) {
    return NextResponse.json(
      { error: "Coaches and staff reports are restricted to club managers." },
      {
        status: 403,
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  }

  const url = new URL(request.url);
  const format = param(url, "format") === "xlsx" ? "xlsx" : "pdf";
  const built = await buildCoachReportDocument({
    report: param(url, "report"),
    year: param(url, "year"),
    month: param(url, "month"),
    coach: param(url, "coach"),
    status: param(url, "status"),
    compensationStatus: param(url, "compensationStatus"),
  });
  if (built.ok === false) {
    return NextResponse.json(
      { error: built.message },
      {
        status: built.status,
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  }

  const filename = coachReportFilename(built.document, format);
  const terminology = await loadClubCoachTerminology();
  const bytes =
    format === "xlsx"
      ? await buildCoachReportWorkbook(built.document, undefined, terminology)
      : await buildCoachReportPdf(built.document, undefined, terminology);

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type":
        format === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
