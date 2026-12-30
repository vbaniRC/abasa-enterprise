import {
  personalizationValuesForRecipient,
  renderRecipientPlaceholders,
} from "@/app/dashboard/communications/_lib/personalization";
import type { ResolvedRecipient } from "@/app/dashboard/communications/_lib/recipients";
import {
  communicationHtmlToText,
  sanitizeCommunicationHtml,
} from "@/app/dashboard/communications/_lib/sanitize";

export type SnapshotBranding = {
  clubName: string;
  displayName: string;
  officialEmail: string | null;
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
  const showBrand = input.brandingEnabled && input.branding.brandingEnabled;
  const footer = showBrand
    ? `<p>${escapeHtml(input.branding.displayName)}</p>${
        input.branding.officialEmail
          ? `<p>${escapeHtml(input.branding.officialEmail)}</p>`
          : ""
      }`
    : "";
  const html = `${personalizedHtml}${footer}`;
  return {
    subject,
    html,
    text: communicationHtmlToText(html),
    values,
  };
}
