import { ModuleAlert, ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import {
  getSentCampaign,
  getSentMessageEvents,
} from "@/app/dashboard/communications/_lib/delivery-actions";
import { communicationsMessages } from "@/app/dashboard/communications/_lib/i18n";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";

export const dynamic = "force-dynamic";

export default async function SentMessagePage({
  params,
}: {
  params: { id: string; messageId: string };
}) {
  await requireCommunicationsManager();
  const copy = communicationsMessages("en");
  const campaign = await getSentCampaign(params.id);
  const message = campaign.ok
    ? campaign.messages.find((row) => row.id === params.messageId)
    : null;

  if (!campaign.ok || !message) {
    return (
      <ModuleShell eyebrow={copy.eyebrow} title={copy.sentTitle} description={copy.sentBody}>
        <ModuleAlert tone="danger">{copy.errorNotFound}</ModuleAlert>
      </ModuleShell>
    );
  }

  const events = await getSentMessageEvents(message.id);

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={message.subject || copy.inspectMessage}
      description={copy.sentBody}
      backHref={`/dashboard/communications/emailing/sent/${params.id}`}
      backLabel={copy.back}
    >
      <ModuleCard title={copy.inspectMessage}>
        <p className="text-sm">
          {copy.recipientName}: {message.recipientName || "—"}
        </p>
        <p className="text-sm">Email: {message.recipientEmail || "—"}</p>
        <p className="text-sm">
          {copy.providerStatus}: {message.status}
        </p>
        <p className="text-sm">
          From: {message.fromDisplayName} &lt;{message.fromAddress}&gt;
        </p>
        <p className="text-sm">Reply-To: {message.replyTo || "—"}</p>
      </ModuleCard>
      <ModuleCard title={copy.exactSentContent}>
        <div
          className="prose max-w-none text-sm"
          dangerouslySetInnerHTML={{
            __html: sanitizeCommunicationHtml(message.html),
          }}
        />
      </ModuleCard>
      <ModuleCard title={copy.deliveryTimeline}>
        {events.ok && events.events.length > 0 ? (
          <ul className="space-y-2 text-sm">
            {events.events.map((event) => (
              <li key={event.id}>
                {event.eventType} · {event.occurredAt}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-content-muted">{copy.sentEmpty}</p>
        )}
      </ModuleCard>
      <ModuleCard title={copy.attachmentMetadata}>
        {events.ok && events.attachments.length > 0 ? (
          <ul className="space-y-2 text-sm">
            {events.attachments.map((attachment) => (
              <li key={attachment.id}>
                {attachment.fileName} · {attachment.mimeType} · {attachment.byteSize}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-content-muted">—</p>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
