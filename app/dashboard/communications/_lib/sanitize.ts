const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "h2",
  "h3",
  "ol",
  "ul",
  "li",
  "a",
]);

const VOID_TAGS = new Set(["br"]);
const ALIGN_TAGS = new Set(["p", "h2", "h3"]);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|svg|math|form|link|meta|base)\b[^>]*>[\s\S]*?<\/\1>/gi;
const DROP_SELF_CLOSING = /<\/?(script|style|iframe|object|embed|svg|math|form|link|meta|base)\b[^>]*>/gi;

function escapeText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeBasicEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function isSafeCommunicationHref(href: string) {
  const value = href.trim();
  if (!value || /[\s<>"'`]/.test(value)) {
    return false;
  }

  const lowered = value.toLowerCase();
  if (
    lowered.startsWith("javascript:") ||
    lowered.startsWith("data:") ||
    lowered.startsWith("vbscript:") ||
    lowered.startsWith("file:")
  ) {
    return false;
  }

  return /^(https?:\/\/|mailto:)/i.test(value);
}

function readAttribute(raw: string, name: string) {
  const pattern = new RegExp(
    `${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    "i"
  );
  const match = raw.match(pattern);
  if (!match) {
    return null;
  }
  return decodeBasicEntities(match[2] ?? match[3] ?? match[4] ?? "");
}

function safeAlign(style: string | null) {
  if (!style) {
    return null;
  }
  const match = style.match(/text-align\s*:\s*(left|center|right)/i);
  return match ? match[1].toLowerCase() : null;
}

function sanitizeAttributes(tag: string, raw: string) {
  if (tag === "a") {
    const href = readAttribute(raw, "href");
    if (!href || !isSafeCommunicationHref(href)) {
      return "";
    }
    return ` href="${escapeText(href.trim())}" rel="noopener noreferrer"`;
  }

  if (ALIGN_TAGS.has(tag)) {
    const align = safeAlign(readAttribute(raw, "style"));
    if (align) {
      return ` style="text-align: ${align}"`;
    }
  }

  return "";
}

/**
 * Allowlist sanitizer for Communications HTML.
 * Keeps email-safe formatting and drops scripts, handlers, and unsafe URLs.
 */
export function sanitizeCommunicationHtml(input: string) {
  const source = String(input ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(DROP_WITH_CONTENT, "")
    .replace(DROP_SELF_CLOSING, "");

  let output = "";
  let cursor = 0;
  const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(source))) {
    output += escapeText(decodeBasicEntities(source.slice(cursor, match.index)));
    const raw = match[0];
    const tag = match[1].toLowerCase();
    const closing = raw.startsWith("</");
    cursor = match.index + raw.length;

    if (!ALLOWED_TAGS.has(tag)) {
      continue;
    }

    if (closing) {
      if (!VOID_TAGS.has(tag)) {
        output += `</${tag}>`;
      }
      continue;
    }

    if (VOID_TAGS.has(tag) || raw.endsWith("/>")) {
      output += `<${tag}>`;
      continue;
    }

    output += `<${tag}${sanitizeAttributes(tag, match[2] ?? "")}>`;
  }

  output += escapeText(decodeBasicEntities(source.slice(cursor)));
  return output;
}

export function communicationHtmlToText(html: string) {
  const sanitized = sanitizeCommunicationHtml(html);
  return decodeBasicEntities(
    sanitized
      .replace(/<\s*br\s*>/gi, "\n")
      .replace(/<\/(p|h2|h3|li)>/gi, "\n")
      .replace(/<li>/gi, "- ")
      .replace(/<[^>]+>/g, "")
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
