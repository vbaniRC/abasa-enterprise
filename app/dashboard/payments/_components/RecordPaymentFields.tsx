"use client";

import { useMemo, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { MemberSearchSelect } from "@/app/dashboard/payments/_components/MemberSearchSelect";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import { PaymentsFieldSpan } from "@/app/dashboard/payments/_components/payments-ui";
import type { SearchableMember } from "@/app/dashboard/payments/_lib/member-search";
import { formatMoney } from "@/app/dashboard/payments/_lib/money";

type OutstandingCharge = {
  id: string;
  memberId: number | null;
  memberName: string;
  status: string;
  outstandingMinor: number;
  currency: string;
};

export function RecordPaymentFields({
  members,
  charges,
  currency,
  locale,
}: {
  members: SearchableMember[];
  charges: OutstandingCharge[];
  currency: string;
  locale: string;
}) {
  const [memberId, setMemberId] = useState<number | null>(null);
  const visibleCharges = useMemo(
    () => charges.filter((charge) => memberId !== null && charge.memberId === memberId),
    [charges, memberId]
  );

  return (
    <>
      <MemberSearchSelect members={members} required onMemberChange={setMemberId} />
      <label className={ui.label}>
        Charge
        <select name="charge_id" className={ui.input} disabled={memberId === null}>
          <option value="">Unallocated payment</option>
          {visibleCharges.map((charge) => (
            <option key={charge.id} value={charge.id}>
              {charge.memberName} · {charge.status} ·{" "}
              {formatMoney(charge.outstandingMinor, charge.currency, locale)} outstanding
            </option>
          ))}
        </select>
      </label>
      <label className={ui.label}>
        Amount
        <input name="amount" className={ui.input} required />
      </label>
      <label className={ui.label}>
        Currency
        <input name="currency" className={ui.input} defaultValue={currency} required />
      </label>
      <div>
        <label className={ui.label} htmlFor="payment-paid-on">
          Payment date
        </label>
        <PaymentsDateField
          id="payment-paid-on"
          name="paid_on"
          defaultValue={new Date().toISOString().slice(0, 10)}
          required
        />
      </div>
      <label className={ui.label}>
        Method
        <select name="method" className={ui.input} defaultValue="bank_transfer">
          <option value="bank_transfer">Bank transfer</option>
          <option value="cash">Cash</option>
          <option value="card_manual">Card payment recorded manually</option>
          <option value="other">Other</option>
        </select>
      </label>
      <PaymentsFieldSpan>
        <label className={ui.label}>
          External reference
          <input name="external_reference" className={ui.input} />
        </label>
      </PaymentsFieldSpan>
      <PaymentsFieldSpan>
        <label className={ui.label}>
          Notes
          <textarea name="notes" className={ui.input} rows={3} />
        </label>
      </PaymentsFieldSpan>
    </>
  );
}
