/**
 * Client-safe helpers for the compact ABASA Pulse ticker.
 * Builds display text only from authorized notification fields already loaded
 * for the current manager. Never invents messages.
 */

export type AbasaPulseTickerNotification = {
  title: string;
  message: string;
};

const TICKER_SEPARATOR = "   ·   ";

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function pulseNotificationLine(
  notification: AbasaPulseTickerNotification
): string {
  const title = oneLine(notification.title);
  const message = oneLine(notification.message);

  if (title && message && title !== message) {
    return `${title}: ${message}`;
  }

  return title || message;
}

/** Joined ticker text, or null when there is nothing authorized to show. */
export function pulseTickerText(
  notifications: readonly AbasaPulseTickerNotification[]
): string | null {
  const lines = notifications
    .map((notification) => pulseNotificationLine(notification))
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return null;
  }

  return lines.join(TICKER_SEPARATOR);
}

/** Slow, length-aware duration so long lines stay readable. */
export function pulseTickerDurationSeconds(text: string): number {
  const seconds = Math.round(text.length * 0.28);
  return Math.min(56, Math.max(16, seconds));
}
