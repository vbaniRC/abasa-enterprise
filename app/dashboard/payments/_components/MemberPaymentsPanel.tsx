import Link from "next/link";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { MembersCard } from "@/app/dashboard/members/_components/member-ui";
import {
  isPaymentsFailure,
  loadMemberPayments,
} from "@/app/dashboard/payments/_lib/data";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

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

  return (
    <MembersCard
      title="Membership Payments"
      description="Current fee, override, billing status, and outstanding balance."
    >
      <div className="grid gap-3 text-sm text-content-muted sm:grid-cols-2">
        <p>
          Current fee:{" "}
          {loaded.pricing.amountMinor !== null && loaded.pricing.currency
            ? formatMoney(loaded.pricing.amountMinor, loaded.pricing.currency)
            : "Review required"}
        </p>
        <p>Override: {loaded.override?.kind ?? "None"}</p>
        <p>Status: {loaded.pricing.status}</p>
        <p>
          Outstanding:{" "}
          {loaded.charges[0]
            ? formatMoney(outstanding, loaded.charges[0].currency)
            : formatMoney(0, loaded.currency)}
        </p>
        <p>
          VAT:{" "}
          {loaded.vat?.confirmed
            ? loaded.vat.treatment
            : "VAT configuration requires confirmation."}
        </p>
      </div>
      <p className="mt-4">
        <Link href={`/dashboard/payments/member/${memberId}`} className={ui.link}>
          Open payment history
        </Link>
      </p>
    </MembersCard>
  );
}
