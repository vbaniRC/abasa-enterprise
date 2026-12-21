"use server";

import { createMembersAuthClient } from "@/app/dashboard/members/_lib/server";

import {
  availabilityState,
  INCIDENT_CONTROL_CONFIRMATION,
  type ImportAvailabilityState,
} from "./incident-control";
import { sanitizeImportClientMessage } from "./import-error-text";

type RpcError = { message: string; code?: string } | null;

function rpcMissing(error: RpcError): boolean {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`;
  return /PGRST202|schema cache|Could not find the function/i.test(text);
}

async function userRpc(
  fn: string,
  args?: Record<string, unknown>
): Promise<{ data: unknown; error: RpcError }> {
  const client = createMembersAuthClient();
  const result = await client.rpc(fn as never, (args ?? {}) as never);
  return {
    data: result.data,
    error: result.error
      ? { message: result.error.message, code: result.error.code }
      : null,
  };
}

export async function readMemberImportAvailability(): Promise<ImportAvailabilityState> {
  const { data, error } = await userRpc("member_import_availability");
  if (error) {
    if (!rpcMissing(error)) {
      console.info("[members-import] availability unread", {
        code: error.code ?? null,
      });
    }
    return "unknown";
  }
  return availabilityState(data);
}

export async function readMemberImportIncidentStatus(): Promise<
  | { canAdminister: false }
  | { canAdminister: true; stopped: boolean; legacyBlocked: boolean }
> {
  const { data, error } = await userRpc("member_import_incident_status");
  if (error || data == null || typeof data !== "object") {
    return { canAdminister: false };
  }
  const body = data as {
    can_administer?: unknown;
    stopped?: unknown;
    legacy_blocked?: unknown;
  };
  if (body.can_administer !== true) return { canAdminister: false };
  return {
    canAdminister: true,
    stopped: body.stopped !== false,
    legacyBlocked: body.legacy_blocked === true,
  };
}

export async function setMemberImportEmergencyStop(input: {
  stopped: boolean;
  note: string;
  confirmation: string;
}): Promise<{ ok: true; stopped: boolean } | { ok: false; message: string }> {
  if (input.confirmation.trim() !== INCIDENT_CONTROL_CONFIRMATION) {
    return {
      ok: false,
      message: `Type ${INCIDENT_CONTROL_CONFIRMATION} before changing import availability.`,
    };
  }
  const { data, error } = await userRpc("member_import_set_emergency_stop", {
    p_stopped: input.stopped,
    p_note: input.note,
  });
  if (error) {
    console.info("[members-import] incident control refused", {
      code: error.code ?? null,
    });
    return { ok: false, message: "Import availability was not changed." };
  }
  const body =
    data != null && typeof data === "object"
      ? (data as { ok?: unknown; stopped?: unknown; message?: unknown })
      : null;
  if (body?.ok !== true) {
    return {
      ok: false,
      message: sanitizeImportClientMessage(
        typeof body?.message === "string" ? body.message : ""
      ) || "Import availability was not changed.",
    };
  }
  return { ok: true, stopped: body.stopped === true };
}

