export const EMAILING_TABS = ["compose", "sent", "drafts", "templates"] as const;

export type EmailingTab = (typeof EMAILING_TABS)[number];

export const EMAILING_PATH = "/dashboard/communications/emailing";

const TEMPLATE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function resolveEmailingTab(
  value: string | string[] | null | undefined
): EmailingTab {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "compose" || raw === "sent" || raw === "drafts" || raw === "templates") {
    return raw;
  }
  return "templates";
}

export function isTemplatePickMode(
  tab: EmailingTab,
  pick: string | string[] | null | undefined
) {
  const raw = Array.isArray(pick) ? pick[0] : pick;
  return tab === "compose" && raw === "template";
}

export function emailingTabHref(
  tab: EmailingTab,
  options?: { pickTemplate?: boolean }
) {
  const params = new URLSearchParams();
  params.set("tab", tab);
  if (tab === "compose" && options?.pickTemplate) {
    params.set("pick", "template");
  }
  return `${EMAILING_PATH}?${params.toString()}`;
}

export function composeFromTemplateHref(templateId: string) {
  return `${EMAILING_PATH}/compose?template=${encodeURIComponent(templateId)}`;
}

export function composeFromMemberHref(memberId: number) {
  return `${EMAILING_PATH}/compose?member=${encodeURIComponent(String(memberId))}`;
}

export function isCommunicationRecordId(value: string | null | undefined) {
  return Boolean(value && TEMPLATE_ID_RE.test(value));
}
