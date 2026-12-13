import { consumeAuthCode } from "@/app/auth/reset/actions";

type ConsumeResult = Awaited<ReturnType<typeof consumeAuthCode>>;

let inFlight: { code: string; promise: Promise<ConsumeResult> } | null = null;

/**
 * Deduplicate PKCE code exchange across React Strict Mode remounts.
 */
export function consumeAuthCodeOnce(code: string): Promise<ConsumeResult> {
  if (inFlight && inFlight.code === code) {
    return inFlight.promise;
  }
  const promise = consumeAuthCode(code);
  inFlight = { code, promise };
  return promise;
}
