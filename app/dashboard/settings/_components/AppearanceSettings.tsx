"use client";

import clsx from "clsx";

import { useUiTheme } from "@/app/providers/ThemeProvider";
import { UI_THEME_OPTIONS, type UiTheme } from "@/lib/theme";

export default function AppearanceSettings() {
  const { theme, setTheme } = useUiTheme();

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-slate-400">
        Choose how the dashboard looks. Your selection is saved in this browser
        and applies immediately.
      </p>

      <div
        className="grid gap-4 md:grid-cols-3"
        role="radiogroup"
        aria-label="Visual theme"
      >
        {UI_THEME_OPTIONS.map((option) => {
          const selected = theme === option.id;

          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setTheme(option.id as UiTheme)}
              className={clsx(
                "rounded-2xl border p-4 text-left transition",
                selected
                  ? "border-blue-200/50 bg-blue-300/10 shadow-[0_0_0_1px_rgba(191,219,254,0.35)]"
                  : "border-white/10 bg-slate-950/40 hover:border-white/25 hover:bg-white/[0.06]"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold text-white">{option.label}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-400">
                    {option.description}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className={clsx(
                    "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                    selected
                      ? "border-blue-200 bg-blue-200"
                      : "border-white/25 bg-transparent"
                  )}
                >
                  {selected ? (
                    <span className="h-2 w-2 rounded-full bg-slate-950" />
                  ) : null}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
