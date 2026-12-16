"use server";

import {
  cancelPasswordRecovery as cancelPasswordRecoveryImpl,
  clearRecoveryAuthCookie,
  consumeAuthCode as consumeAuthCodeImpl,
  consumeRecoveryTokenHash as consumeRecoveryTokenHashImpl,
  getPasswordRecoveryStatus as getPasswordRecoveryStatusImpl,
  rejectNonRecoverySession as rejectNonRecoverySessionImpl,
  updatePasswordWithRecovery as updatePasswordWithRecoveryImpl,
} from "@/app/auth/reset/_lib/recovery-server";

export async function consumeAuthCode(code: string) {
  return consumeAuthCodeImpl(code);
}

export async function consumeRecoveryTokenHash(tokenHash: string) {
  return consumeRecoveryTokenHashImpl(tokenHash);
}

export async function getPasswordRecoveryStatus() {
  return getPasswordRecoveryStatusImpl();
}

export async function rejectNonRecoverySession() {
  return rejectNonRecoverySessionImpl();
}

export async function updatePasswordWithRecovery(input: {
  password: string;
  confirmPassword: string;
}) {
  return updatePasswordWithRecoveryImpl(input);
}

export async function cancelPasswordRecovery() {
  return cancelPasswordRecoveryImpl();
}

/** Clears recovery authorization after ordinary login / logout. */
export async function clearPasswordRecoveryAuthorization() {
  clearRecoveryAuthCookie();
}
