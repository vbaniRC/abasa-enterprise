/**
 * Incident control for member import.
 * Club managers never receive a control that changes the database stop.
 * Applying the migration does not change the stop or enroll an operator.
 */

export const INCIDENT_CONTROL_CONFIRMATION = "CONFIRM INCIDENT CONTROL";

export const IMPORT_UNAVAILABLE_MESSAGE =
  "Import is temporarily unavailable. Please try again later or contact your club administrator.";

export type ImportAvailabilityState = "available" | "unavailable" | "unknown";

export function availabilityState(value: unknown): ImportAvailabilityState {
  if (value == null || typeof value !== "object") return "unknown";
  const available = (value as { available?: unknown }).available;
  if (available === true) return "available";
  if (available === false) return "unavailable";
  return "unknown";
}
