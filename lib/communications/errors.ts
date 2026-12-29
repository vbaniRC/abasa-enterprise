import type {
  NormalizedProviderError,
  ProviderErrorCode,
} from "@/lib/communications/types";

const RETRYABLE: ReadonlySet<ProviderErrorCode> = new Set<ProviderErrorCode>([
  "rate_limited",
  "unavailable",
]);

export function normalizeCommunicationsProviderError(
  error: unknown
): NormalizedProviderError {
  const message =
    error instanceof Error ? error.message : "Unknown provider error";
  const lowered = message.toLowerCase();

  let code: ProviderErrorCode = "unknown";
  if (lowered.includes("disabled") || lowered.includes("not enabled")) {
    code = "disabled";
  } else if (lowered.includes("not configured") || lowered.includes("missing")) {
    code = "not_configured";
  } else if (lowered.includes("rate")) {
    code = "rate_limited";
  } else if (lowered.includes("unauthorized") || lowered.includes("forbidden")) {
    code = "unauthorized";
  } else if (lowered.includes("invalid")) {
    code = "invalid_request";
  } else if (lowered.includes("unavailable") || lowered.includes("timeout")) {
    code = "unavailable";
  }

  return {
    provider: "resend",
    code,
    retryable: RETRYABLE.has(code),
    message: "Email provider request failed.",
  };
}

export class CommunicationsProviderDisabledError extends Error {
  constructor() {
    super("Communications delivery is disabled in E1.");
    this.name = "CommunicationsProviderDisabledError";
  }
}
