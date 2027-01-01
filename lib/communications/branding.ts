export type CommunicationBrandingFooterInput = {
  displayName: string;
  officialEmail: string | null;
  logoUrl: string | null;
  brandingEnabled: boolean;
};

export type CommunicationBrandingFooter = {
  html: string;
  text: string;
  logoUrl: string | null;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function safeCommunicationLogoUrl(value: string | null | undefined) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > 2000) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function displayableOfficialEmail(value: string | null | undefined) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed.toLowerCase())) return "";
  return trimmed;
}

export function buildCommunicationBrandingFooter(
  input: CommunicationBrandingFooterInput
): CommunicationBrandingFooter {
  if (!input.brandingEnabled) {
    return { html: "", text: "", logoUrl: null };
  }

  const displayName = String(input.displayName ?? "").trim() || "ABASA";
  const officialEmail = displayableOfficialEmail(input.officialEmail);
  const logoUrl = safeCommunicationLogoUrl(input.logoUrl);
  const logoHtml = logoUrl
    ? `<p><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(displayName)}" width="64" style="display:block;width:64px;height:auto;max-width:64px;border:0;" /></p>`
    : "";
  const emailHtml = officialEmail ? `<p>${escapeHtml(officialEmail)}</p>` : "";
  const textLines = [displayName];
  if (officialEmail) textLines.push(officialEmail);

  return {
    html: `${logoHtml}<p>${escapeHtml(displayName)}</p>${emailHtml}`,
    text: textLines.join("\n"),
    logoUrl,
  };
}
