import Link from "next/link";

import { ModuleAlert, ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import {
  getSentCampaign,
  getSentMessageEvents,
  recoverEverydayCommunicationsQueue,
} from "@/app/dashboard/communications/_lib/delivery-actions";
import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";

export const dynamic = "force-dynamic";

export default async function SentCampaignPage({
  params,
}: {
  params: { id: string };
}) {
  await requireCommunicationsManager();
  await recoverEverydayCommunicationsQueue();
  const copy = communicationsMessages("en");
  const campaign = await getSentCampaign(params.id);

  if (!campaign.ok) {
    return (
      <ModuleShell eyebrow={copy.eyebrow} title={copy.sentTitle} description={copy.sentBody}>
        <ModuleAlert tone="danger">{copy.errorNotFound}</ModuleAlert>
      </ModuleShell>
    );
  }

  const first = campaign.messages[0];
  const events = first ? await getSentMessageEvents(first.id) : null;

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={first?.subject || copy.sentTitle}
      description={copy.sentBody}
      backHref="/dashboard/communications/emailing?tab=sent"
      backLabel={copy.back}
    >
      <ModuleCard title={copy.inspectCampaign}>
        <p className="text-sm text-content">
          {copy.recipientCount}: {campaign.messages.length}
        </p>
        <div className={`${ui.tableWrap} mt-4`}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>{copy.recipientName}</th>
                <th className={ui.th}>Email</th>
                <th className={ui.th}>{copy.providerStatus}</th>
                <th className={ui.th}>{copy.actions}</th>
              </tr>
            </thead>
            <tbody>
              {campaign.messages.map((message) => (
                <tr key={message.id} className={ui.tr}>
                  <td className={ui.td}>{message.recipientName || "—"}</td>
                  <td className={ui.td}>{message.recipientEmail || "—"}</td>
                  <td className={ui.td}>{message.status}</td>
                  <td className={ui.td}>
                    <Link
                      className={ui.link}
                      href={`/dashboard/communications/emailing/sent/${params.id}/${message.id}`}
                    >
                      {copy.inspectMessage}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ModuleCard>
      {first ? (
        <ModuleCard title={copy.exactSentContent}>
          <p className="text-sm text-heading">{first.subject}</p>
          <div
            className="prose mt-3 max-w-none text-sm"
            dangerouslySetInnerHTML={{
              __html: sanitizeCommunicationHtml(first.html),
            }}
          />
        </ModuleCard>
      ) : null}
      {events?.ok ? (
        <ModuleCard title={copy.deliveryTimeline}>
          {events.events.length === 0 ? (
            <p className="text-sm text-content-muted">{copy.sentEmpty}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {events.events.map((event) => (
                <li key={event.id}>
                  {event.eventType} · {event.occurredAt}
                </li>
              ))}
            </ul>
          )}
        </ModuleCard>
      ) : null}
    </ModuleShell>
  );
}
