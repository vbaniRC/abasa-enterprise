"use client";

import { useEffect, useState } from "react";

import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { EmailPreview } from "@/app/dashboard/communications/_components/EmailPreview";
import { LocaleSwitch } from "@/app/dashboard/communications/_components/LocaleSwitch";
import type { CommunicationBranding } from "@/app/dashboard/communications/_lib/actions";
import {
  communicationsMessages,
  resolveCommunicationsLocale,
  type CommunicationsLocale,
} from "@/app/dashboard/communications/_lib/i18n";

const LOCALE_KEY = "abasa-communications-locale";

export function PreviewPageClient({
  subject,
  htmlBody,
  brandingEnabled,
  branding,
}: {
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
  branding: CommunicationBranding;
}) {
  const [locale, setLocale] = useState<CommunicationsLocale>("en");
  const copy = communicationsMessages(locale);

  useEffect(() => {
    const stored = window.localStorage.getItem(LOCALE_KEY);
    if (stored) setLocale(resolveCommunicationsLocale(stored));
  }, []);

  return (
    <ModuleShell
      eyebrow={copy.eyebrow}
      title={copy.previewTitle}
      description={copy.previewNoSend}
      backHref="/dashboard/communications/emailing"
      backLabel={copy.back}
      action={
        <LocaleSwitch
          locale={locale}
          copy={copy}
          onChange={(next) => {
            setLocale(next);
            window.localStorage.setItem(LOCALE_KEY, next);
          }}
        />
      }
    >
      <ModuleCard>
        <EmailPreview
          subject={subject}
          htmlBody={htmlBody}
          brandingEnabled={brandingEnabled}
          branding={branding}
          copy={copy}
        />
      </ModuleCard>
    </ModuleShell>
  );
}
