import type { CommunicationStatus } from "@/lib/communications/types";

const TRANSITIONS: Record<CommunicationStatus, readonly CommunicationStatus[]> = {
  draft: ["queued", "cancelled"],
  queued: ["sending", "cancelled"],
  sending: ["sent", "failed"],
  sent: ["delivered", "bounced", "complained", "failed"],
  delivered: ["complained"],
  bounced: [],
  failed: [],
  complained: [],
  cancelled: [],
};

export function canTransitionCommunicationStatus(
  from: CommunicationStatus,
  to: CommunicationStatus
) {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function applyDeliveryEventStatus(
  current: CommunicationStatus,
  eventType: CommunicationStatus | "delayed" | "ignored"
): CommunicationStatus {
  if (eventType === "delayed" || eventType === "ignored") {
    return current;
  }
  if (current === eventType) {
    return current;
  }
  if (canTransitionCommunicationStatus(current, eventType)) {
    return eventType;
  }
  return current;
}
