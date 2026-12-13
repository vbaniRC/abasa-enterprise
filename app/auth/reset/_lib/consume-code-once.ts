import { consumeAuthCode } from "@/app/auth/reset/actions";

type ConsumeResult = Awaited<ReturnType<typeof consumeAuthCode>>;

let inFlight: { code: string; promise: Promise<ConsumeResult> } | null = null;

/**
 * Deduplicate an in-flight PKCE code exchange across React Strict Mode remounts.
 * Completed exchanges are not cached.
 */
export function consumeAuthCodeOnce(code: string): Promise<ConsumeResult> {
  if (inFlight && inFlight.code === code) {
    return inFlight.promise;
  }
  const promise = consumeAuthCode(code);
  inFlight = { code, promise };
  void promise.finally(() => {
    if (inFlight?.promise === promise) {
      inFlight = null;
    }
  });
  return promise;
}
