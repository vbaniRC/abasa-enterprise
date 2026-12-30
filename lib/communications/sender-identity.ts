const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEADER_UNSAFE = /[\r\n\0]/;

export type SenderIdentityInput = {
  displayName: string;
  fromAddress: string | null | undefined;
  verifiedDomain: string | null | undefined;
  replyMode: "no_reply" | "reply_enabled";
  replyToEmail: string | null | undefined;
  replyToConfirmed: boolean;
};

export type SenderIdentity =
  | {
      ok: true;
      displayName: string;
      fromAddress: string;
      fromHeader: string;
      replyTo: string | null;
    }
  | {
      ok: false;
      code:
        | "missing_from"
        | "invalid_from"
        | "unverified_domain"
        | "invalid_display_name"
        | "missing_reply_to"
        | "invalid_reply_to";
    };

export function normalizeEmail(value: string | null | undefined) {
  const trimmed = String(value ?? "")
    .trim()
    .toLowerCase();
  return trimmed || null;
}

export function isValidEmail(value: string | null | undefined) {
  const email = normalizeEmail(value);
  return Boolean(email && EMAIL_RE.test(email) && !HEADER_UNSAFE.test(email));
}

export function emailDomain(value: string) {
  const email = normalizeEmail(value);
  if (!email) return null;
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1) : null;
}

export function isForbiddenSendingDomain(domain: string | null | undefined) {
  const value = String(domain ?? "")
    .trim()
    .toLowerCase();
  return !value || value === "abasa.invalid" || value.endsWith(".invalid");
}

export function resolveSenderIdentity(
  input: SenderIdentityInput
): SenderIdentity {
  const displayName = String(input.displayName ?? "").trim();
  if (!displayName || HEADER_UNSAFE.test(displayName) || displayName.includes("<")) {
    return { ok: false, code: "invalid_display_name" };
  }

  const fromAddress = normalizeEmail(input.fromAddress);
  if (!fromAddress) {
    return { ok: false, code: "missing_from" };
  }
  if (!isValidEmail(fromAddress)) {
    return { ok: false, code: "invalid_from" };
  }

  const domain = emailDomain(fromAddress);
  const verified = String(input.verifiedDomain ?? "")
    .trim()
    .toLowerCase();
  if (
    isForbiddenSendingDomain(domain) ||
    !verified ||
    isForbiddenSendingDomain(verified) ||
    domain !== verified
  ) {
    return { ok: false, code: "unverified_domain" };
  }

  let replyTo: string | null = null;
  if (input.replyMode === "reply_enabled") {
    const candidate = normalizeEmail(input.replyToEmail);
    if (!input.replyToConfirmed || !candidate) {
      return { ok: false, code: "missing_reply_to" };
    }
    if (!isValidEmail(candidate)) {
      return { ok: false, code: "invalid_reply_to" };
    }
    replyTo = candidate;
  }

  return {
    ok: true,
    displayName,
    fromAddress,
    fromHeader: `${displayName} <${fromAddress}>`,
    replyTo,
  };
}
