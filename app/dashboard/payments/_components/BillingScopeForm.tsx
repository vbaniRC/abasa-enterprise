"use client";

import { useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { MemberSearchSelect } from "@/app/dashboard/payments/_components/MemberSearchSelect";
import { PaymentsDateField } from "@/app/dashboard/payments/_components/PaymentsDateField";
import type { SearchableMember } from "@/app/dashboard/payments/_lib/member-search";

export function BillingScopeForm({
  members,
  groups,
  scope,
  memberId,
  groupId,
  frequency,
  anchorDate,
}: {
  members: SearchableMember[];
  groups: Array<{ id: string; name: string }>;
  scope: string;
  memberId: number | null;
  groupId: string;
  frequency: string;
  anchorDate: string;
}) {
  const [selectedScope, setSelectedScope] = useState(scope);

  return (
    <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" method="get">
      <label className={ui.label}>
        Billing scope
        <select
          name="scope"
          className={ui.input}
          value={selectedScope}
          onChange={(event) => setSelectedScope(event.target.value)}
          required
        >
          <option value="">Select billing scope</option>
          <option value="individual">Individual member</option>
          <option value="group">Selected group</option>
          <option value="club">Entire club</option>
        </select>
      </label>
      {selectedScope === "individual" ? (
        <div className="sm:col-span-2">
          <MemberSearchSelect
            members={members}
            defaultMemberId={memberId}
            required
          />
        </div>
      ) : null}
      {selectedScope === "group" ? (
        <label className={ui.label}>
          Group
          <select name="group_id" className={ui.input} defaultValue={groupId} required>
            <option value="">Select group</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={ui.label}>
        Frequency
        <select name="frequency" className={ui.input} defaultValue={frequency}>
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="annually">Annually</option>
          <option value="one_time">One-time</option>
        </select>
      </label>
      <div>
        <label className={ui.label} htmlFor="billing-anchor-date">
          Anchor date
        </label>
        <PaymentsDateField id="billing-anchor-date" name="date" defaultValue={anchorDate} />
      </div>
      <div className="flex items-end">
        <button className={`${ui.btnSecondary} w-full sm:w-auto`} type="submit">
          Preview
        </button>
      </div>
    </form>
  );
}
