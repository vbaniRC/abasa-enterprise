import { findUnknownPlaceholders } from "@/app/dashboard/communications/_lib/placeholders";
import {
  communicationHtmlToText,
  sanitizeCommunicationHtml,
} from "@/app/dashboard/communications/_lib/sanitize";

export const COMMUNICATION_CATEGORIES = [
  "operational",
  "financial",
  "marketing",
] as const;

export type CommunicationCategory = (typeof COMMUNICATION_CATEGORIES)[number];

export const TEMPLATE_NAME_MAX = 120;
export const SUBJECT_MAX = 200;
export const BODY_MAX = 100000;

export type CommunicationContentInput = {
  name?: string;
  category: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
  requireName?: boolean;
  requireSubject?: boolean;
};

export type ValidatedCommunicationContent = {
  name: string;
  category: CommunicationCategory;
  subject: string;
  htmlBody: string;
  textBody: string;
  brandingEnabled: boolean;
};

export function isCommunicationCategory(
  value: string
): value is CommunicationCategory {
  return (COMMUNICATION_CATEGORIES as readonly string[]).includes(value);
}

export function validateCommunicationContent(
  input: CommunicationContentInput
):
  | { ok: true; value: ValidatedCommunicationContent }
  | { ok: false; code: string } {
  const name = (input.name ?? "").trim();
  const category = input.category.trim().toLowerCase();
  const subject = input.subject.trim();
  const htmlBody = sanitizeCommunicationHtml(input.htmlBody ?? "");
  const textBody = communicationHtmlToText(htmlBody);

  if (input.requireName !== false) {
    if (!name || name.length > TEMPLATE_NAME_MAX) {
      return { ok: false, code: "invalid_name" };
    }
  }

  if (!isCommunicationCategory(category)) {
    return { ok: false, code: "invalid_category" };
  }

  if (input.requireSubject !== false) {
    if (!subject || subject.length > SUBJECT_MAX) {
      return { ok: false, code: "invalid_subject" };
    }
  } else if (subject.length > SUBJECT_MAX) {
    return { ok: false, code: "invalid_subject" };
  }

  if (htmlBody.length > BODY_MAX || textBody.length > BODY_MAX) {
    return { ok: false, code: "too_large" };
  }

  const unknown = [
    ...findUnknownPlaceholders(subject),
    ...findUnknownPlaceholders(htmlBody),
    ...findUnknownPlaceholders(textBody),
  ];
  if (unknown.length > 0) {
    return { ok: false, code: "unknown_placeholder" };
  }

  return {
    ok: true,
    value: {
      name,
      category,
      subject: input.requireSubject === false ? input.subject.trim() : subject,
      htmlBody,
      textBody,
      brandingEnabled: Boolean(input.brandingEnabled),
    },
  };
}

export function duplicateTemplateName(name: string) {
  const base = name.trim() || "Template";
  const suffix = " (copy)";
  const trimmed = base.slice(0, Math.max(1, TEMPLATE_NAME_MAX - suffix.length));
  return `${trimmed}${suffix}`;
}

export function editorFingerprint(value: {
  name?: string;
  category: string;
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
}) {
  return JSON.stringify({
    name: value.name ?? "",
    category: value.category,
    subject: value.subject,
    htmlBody: value.htmlBody,
    brandingEnabled: value.brandingEnabled,
  });
}
