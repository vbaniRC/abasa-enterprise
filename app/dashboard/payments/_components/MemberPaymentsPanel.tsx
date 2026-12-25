import Link from "next/link";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { MembersCard } from "@/app/dashboard/members/_components/member-ui";
import { MemberFeeSummary } from "@/app/dashboard/payments/_components/MemberFeeSummary";
import {
  isPaymentsFailure,
  loadMemberPayments,
} from "@/app/dashboard/payments/_lib/data";

export async function MemberPaymentsPanel({ memberId }: { memberId: number }) {
  const loaded = await loadMemberPayments(memberId);
  if (isPaymentsFailure(loaded)) {
    return (
      <MembersCard title="Membership Payments">
        <p className="text-sm text-content-muted">{loaded.message}</p>
      </MembersCard>
    );
  }

  const outstanding = loaded.charges.reduce(
    (sum, charge) =>
      sum + (Number(charge.gross_amount_minor) - Number(charge.allocated_minor)),
    0
  );
  const openCharge = loaded.charges.find(
    (charge) => charge.status !== "PAID" && charge.status !== "CANCELLED"
  );

  return (
    <MembersCard
      title="Membership Payments"
      description="Current fee, upcoming fee, billing status, and outstanding balance."
    >
      <MemberFeeSummary
        display={loaded.feeDisplay}
        overrideKind={loaded.override?.kind ?? null}
        billingStatus={openCharge?.status ?? (loaded.charges[0]?.status ?? "No charges generated")}
        outstandingMinor={outstanding}
        outstandingCurrency={loaded.charges[0]?.currency ?? loaded.currency}
        locale={loaded.locale}
      />
      <p className="mt-4">
        <Link href={`/dashboard/payments/member/${memberId}`} className={ui.link}>
          Open payment history
        </Link>
      </p>
    </MembersCard>
  );
}
