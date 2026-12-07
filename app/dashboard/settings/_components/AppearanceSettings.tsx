"use client";

import clsx from "clsx";

import { useUiTheme } from "@/app/providers/ThemeProvider";
import { UI_THEME_OPTIONS, type UiTheme } from "@/lib/theme";

export default function AppearanceSettings() {
  const { theme, setTheme } = useUiTheme();

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-content-muted">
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
                  ? "border-accent/50 bg-accent/10 shadow-panel"
                  : "border-panel bg-panel-inset hover:border-panel-strong hover:bg-panel-soft"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold text-heading">
                    {option.label}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-content-muted">
                    {option.description}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className={clsx(
                    "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                    selected
                      ? "border-accent bg-accent"
                      : "border-panel-strong bg-transparent"
                  )}
                >
                  {selected ? (
                    <span className="h-2 w-2 rounded-full bg-background" />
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