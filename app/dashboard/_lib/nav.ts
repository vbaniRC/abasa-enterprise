import "server-only";

/**
 * Server navigation helpers for the dashboard shell.
 * Pass only serialisable NavLinkKey values across the Server→Client boundary.
 * Icon components are resolved inside the Client Sidebar.
 */
export {
  navKeysForAccess,
  type NavLinkKey,
} from "@/app/dashboard/_lib/authz-shared";
