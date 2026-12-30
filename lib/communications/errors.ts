import type {
  NormalizedProviderError,
  ProviderErrorCode,
} from "@/lib/communications/types";

const RETRYABLE: ReadonlySet<ProviderErrorCode> = new Set<ProviderErrorCode>([
  "rate_limited",
  "unavailable",
  "timeout",
  "unknown_outcome",
]);

const AMBIGUOUS: ReadonlySet<ProviderErrorCode> = new Set<ProviderErrorCode>([
  "timeout",
  "unknown_outcome",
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
  } else if (
    lowered.includes("timeout") ||
    lowered.includes("timed out") ||
    lowered.includes("aborted")
  ) {
    code = "timeout";
  } else if (lowered.includes("unknown outcome") || lowered.includes("network")) {
    code = "unknown_outcome";
  } else if (lowered.includes("invalid")) {
    code = "invalid_request";
  } else if (lowered.includes("unavailable")) {
    code = "unavailable";
  }

  return {
    provider: "resend",
    code,
    retryable: RETRYABLE.has(code),
    ambiguous: AMBIGUOUS.has(code),
    message: "Email provider request failed.",
  };
}

export class CommunicationsProviderDisabledError extends Error {
  constructor() {
    super("Communications delivery is disabled.");
    this.name = "CommunicationsProviderDisabledError";
  }
}

export class CommunicationsProviderNotConfiguredError extends Error {
  constructor() {
    super("Communications provider is not configured.");
    this.name = "CommunicationsProviderNotConfiguredError";
  }
}

export class CommunicationsProviderTimeoutError extends Error {
  constructor() {
    super("Communications provider request timed out.");
    this.name = "CommunicationsProviderTimeoutError";
  }
}

export class CommunicationsProviderUnknownOutcomeError extends Error {
  constructor() {
    super("Communications provider outcome is unknown.");
    this.name = "CommunicationsProviderUnknownOutcomeError";
  }
}
