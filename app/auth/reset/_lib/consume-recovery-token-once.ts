import { consumeRecoveryTokenHash } from "@/app/auth/reset/actions";

type ConsumeResult = Awaited<ReturnType<typeof consumeRecoveryTokenHash>>;

let inFlight: { tokenHash: string; promise: Promise<ConsumeResult> } | null =
  null;

/**
 * Deduplicate an in-flight branded recovery verifyOtp across React Strict Mode
 * remounts and concurrent bootstrap calls. Completed verifications are not cached.
 */
export function consumeRecoveryTokenHashOnce(
  tokenHash: string
): Promise<ConsumeResult> {
  if (inFlight && inFlight.tokenHash === tokenHash) {
    return inFlight.promise;
  }
  const promise = consumeRecoveryTokenHash(tokenHash);
  inFlight = { tokenHash, promise };
  void promise.finally(() => {
    if (inFlight?.promise === promise) {
      inFlight = null;
    }
  });
  return promise;
}
