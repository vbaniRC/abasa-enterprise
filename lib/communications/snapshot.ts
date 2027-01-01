import {
  personalizationValuesForRecipient,
  renderRecipientPlaceholders,
} from "@/app/dashboard/communications/_lib/personalization";
import type { ResolvedRecipient } from "@/app/dashboard/communications/_lib/recipients";
import {
  communicationHtmlToText,
  sanitizeCommunicationHtml,
} from "@/app/dashboard/communications/_lib/sanitize";
import { buildCommunicationBrandingFooter } from "@/lib/communications/branding";

export type SnapshotBranding = {
  clubName: string;
  displayName: string;
  officialEmail: string | null;
  logoUrl?: string | null;
  brandingEnabled: boolean;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildPersonalizedSnapshot(input: {
  subject: string;
  htmlBody: string;
  recipient: ResolvedRecipient;
  branding: SnapshotBranding;
  brandingEnabled: boolean;
}) {
  const values = personalizationValuesForRecipient(
    input.recipient,
    input.branding.clubName
  );
  const subject = renderRecipientPlaceholders(input.subject, values).trim();
  const htmlValues = {
    ...values,
    club_name: escapeHtml(values.club_name),
    member_first_name: escapeHtml(values.member_first_name),
    member_last_name: escapeHtml(values.member_last_name),
    parent_first_name: escapeHtml(values.parent_first_name),
    parent_last_name: escapeHtml(values.parent_last_name),
  };
  const personalizedHtml = sanitizeCommunicationHtml(
    renderRecipientPlaceholders(input.htmlBody, htmlValues)
  );
  const footer = buildCommunicationBrandingFooter({
    displayName: input.branding.displayName,
    officialEmail: input.branding.officialEmail,
    logoUrl: input.branding.logoUrl ?? null,
    brandingEnabled: input.brandingEnabled && input.branding.brandingEnabled,
  });
  const html = `${personalizedHtml}${footer.html}`;
  const bodyText = communicationHtmlToText(personalizedHtml);
  const text = footer.text ? `${bodyText}\n\n${footer.text}` : bodyText;
  return {
    subject,
    html,
    text,
    values,
  };
}
