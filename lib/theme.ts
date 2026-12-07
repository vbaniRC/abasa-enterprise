export const UI_THEME_STORAGE_KEY = "abasa.ui-theme";

export const UI_THEMES = ["premium", "stripe", "horizon"] as const;

export type UiTheme = (typeof UI_THEMES)[number];

export const DEFAULT_UI_THEME: UiTheme = "premium";

export const UI_THEME_OPTIONS: ReadonlyArray<{
  id: UiTheme;
  label: string;
  description: string;
}> = [
  {
    id: "premium",
    label: "Premium",
    description:
      "The current ABASA Enterprise look: dark glass surfaces, soft glow, and high-contrast accents.",
  },
  {
    id: "stripe",
    label: "Stripe",
    description:
      "Clean, precise, and minimalist. Black, white, and neutral greys with colour reserved for actions and status.",
  },
  {
    id: "horizon",
    label: "Horizon",
    description:
      "Warm ivory surfaces, graphite typography, and a deep forest accent for a modern sports-club feel.",
  },
];

export function isUiTheme(value: unknown): value is UiTheme {
  return typeof value === "string" && (UI_THEMES as readonly string[]).includes(value);
}

export function parseUiTheme(value: unknown): UiTheme | null {
  return isUiTheme(value) ? value : null;
}

export function resolveUiTheme(value: unknown): UiTheme {
  return parseUiTheme(value) ?? DEFAULT_UI_THEME;
}

/**
 * Runs before React hydration so a stored theme can apply without a visible flash.
 * Safe to keep in sync with UI_THEME_STORAGE_KEY / UI_THEMES / DEFAULT_UI_THEME above.
 */
export const UI_THEME_INIT_SCRIPT = `(() => {
  try {
    var key = ${JSON.stringify(UI_THEME_STORAGE_KEY)};
    var allowed = ${JSON.stringify(UI_THEMES)};
    var stored = window.localStorage.getItem(key);
    var theme = allowed.indexOf(stored) !== -1 ? stored : ${JSON.stringify(DEFAULT_UI_THEME)};
    document.documentElement.setAttribute("data-ui-theme", theme);
  } catch (error) {
    document.documentElement.setAttribute(
      "data-ui-theme",
      ${JSON.stringify(DEFAULT_UI_THEME)}
    );
  }
})();`;
