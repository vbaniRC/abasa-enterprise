"use client";

import { useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { CommunicationBranding } from "@/app/dashboard/communications/_lib/actions";
import type { CommunicationsCopy } from "@/app/dashboard/communications/_lib/i18n";
import { renderPreviewPlaceholders } from "@/app/dashboard/communications/_lib/placeholders";
import { sanitizeCommunicationHtml } from "@/app/dashboard/communications/_lib/sanitize";

export function EmailPreview({
  subject,
  htmlBody,
  brandingEnabled,
  branding,
  copy,
}: {
  subject: string;
  htmlBody: string;
  brandingEnabled: boolean;
  branding: CommunicationBranding;
  copy: CommunicationsCopy;
}) {
  const [width, setWidth] = useState<"desktop" | "mobile">("desktop");
  const safeHtml = sanitizeCommunicationHtml(
    renderPreviewPlaceholders(htmlBody, branding.clubName)
  );
  const safeSubject = renderPreviewPlaceholders(subject, branding.clubName);
  const showBrand = brandingEnabled && branding.brandingEnabled;

  return (
    <div className="space-y-4">
      <p className="text-sm text-content-muted">{copy.previewNoSend}</p>
      <p className="text-sm text-content-muted">{copy.previewSample}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={width === "desktop" ? ui.btnPrimary : ui.btnSecondary}
          onClick={() => setWidth("desktop")}
        >
          {copy.previewDesktop}
        </button>
        <button
          type="button"
          className={width === "mobile" ? ui.btnPrimary : ui.btnSecondary}
          onClick={() => setWidth("mobile")}
        >
          {copy.previewMobile}
        </button>
      </div>
      <div
        className={`mx-auto rounded-3xl border border-panel bg-white p-6 text-slate-900 shadow-panel ${
          width === "mobile" ? "max-w-sm" : "max-w-3xl"
        }`}
      >
        <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
          {copy.previewSubject}
        </p>
        <h2 className="mt-2 text-xl font-semibold">{safeSubject || "—"}</h2>
        {showBrand && branding.logoUrl ? (
          <img
            src={branding.logoUrl}
            alt=""
            className="mt-6 h-16 w-16 rounded-2xl object-cover"
          />
        ) : null}
        <div
          className="prose mt-6 max-w-none text-sm leading-6"
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
        {showBrand ? (
          <footer className="mt-8 border-t border-slate-200 pt-4 text-sm text-slate-600">
            <p className="font-semibold text-slate-900">{branding.displayName}</p>
            {branding.officialEmail ? (
              <p>
                {copy.footerSignature}: {branding.officialEmail}
              </p>
            ) : null}
          </footer>
        ) : null}
      </div>
    </div>
  );
}
