"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ModuleCard, ModuleEmpty, ui } from "@/app/dashboard/_components/ModuleShell";
import type { SentCampaignSummary } from "@/app/dashboard/communications/_lib/delivery-actions";
import {
  communicationsMessages,
  resolveCommunicationsLocale,
  type CommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";

const LOCALE_KEY = "abasa-communications-locale";

export function SentHistory({
  campaigns,
  loadError,
}: {
  campaigns: SentCampaignSummary[];
  loadError: string | null;
}) {
  const [locale, setLocale] = useState<CommunicationsLocale>("en");
  const copy = communicationsMessages(locale);

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_KEY);
    if (stored) setLocale(resolveCommunicationsLocale(stored));
  }, []);

  return (
    <ModuleCard title={copy.sentTitle} description={copy.sentBody}>
      {loadError ? <p className="text-sm text-danger">{loadError}</p> : null}
      {campaigns.length === 0 ? (
        <ModuleEmpty title={copy.sentTitle} message={copy.sentEmpty} />
      ) : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>{copy.subject}</th>
                <th className={ui.th}>{copy.sender}</th>
                <th className={ui.th}>{copy.updated}</th>
                <th className={ui.th}>{copy.recipientCount}</th>
                <th className={ui.th}>{copy.sentCount}</th>
                <th className={ui.th}>{copy.deliveredCount}</th>
                <th className={ui.th}>{copy.failedCount}</th>
                <th className={ui.th}>{copy.bouncedCount}</th>
                <th className={ui.th}>{copy.actions}</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((campaign) => (
                <tr key={campaign.id} className={ui.tr}>
                  <td className={ui.td}>{campaign.subject || "—"}</td>
                  <td className={ui.td}>{campaign.sender || "—"}</td>
                  <td className={ui.td}>{campaign.createdAt || "—"}</td>
                  <td className={ui.td}>{campaign.recipientCount}</td>
                  <td className={ui.td}>{campaign.sentCount}</td>
                  <td className={ui.td}>{campaign.deliveredCount}</td>
                  <td className={ui.td}>{campaign.failedCount}</td>
                  <td className={ui.td}>{campaign.bouncedCount}</td>
                  <td className={ui.td}>
                    <Link
                      className={ui.link}
                      href={`/dashboard/communications/emailing/sent/${campaign.id}`}
                    >
                      {copy.inspectCampaign}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ModuleCard>
  );
}
