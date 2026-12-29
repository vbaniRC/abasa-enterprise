"use client";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { CommunicationsCopy, CommunicationsLocale } from "@/app/dashboard/communications/_lib/i18n";

export function LocaleSwitch({
  locale,
  copy,
  onChange,
}: {
  locale: CommunicationsLocale;
  copy: CommunicationsCopy;
  onChange: (locale: CommunicationsLocale) => void;
}) {
  return (
    <label className={ui.label}>
      {copy.language}
      <select
        className={ui.input}
        value={locale}
        onChange={(event) => onChange(event.target.value === "hr" ? "hr" : "en")}
      >
        <option value="en">{copy.english}</option>
        <option value="hr">{copy.croatian}</option>
      </select>
    </label>
  );
}
