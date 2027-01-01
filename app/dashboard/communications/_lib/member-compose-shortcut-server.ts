import "server-only";

import { requireCommunicationsManager } from "@/app/dashboard/communications/_lib/authz";
import { previewCommunicationRecipients } from "@/app/dashboard/communications/_lib/compose-actions";
import {
  memberComposeSelection,
  memberComposeSelectionIsIsolated,
  parseMemberComposeId,
} from "@/app/dashboard/communications/_lib/member-compose-shortcut";
import type { RecipientSelection } from "@/app/dashboard/communications/_lib/recipients";

export type MemberComposeShortcut =
  | {
      ok: true;
      memberId: number;
      displayName: string;
      email: string;
      selection: RecipientSelection;
    }
  | {
      ok: false;
      code: "invalid_member" | "not_found" | "missing_email" | "invalid_email" | "load_failed" | "no_club";
      memberId: number | null;
      displayName: string | null;
    };

export async function resolveMemberComposeShortcut(
  rawMemberId: string | string[] | null | undefined
): Promise<MemberComposeShortcut> {
  const access = await requireCommunicationsManager();
  if (!access.clubId) {
    return {
      ok: false,
      code: "no_club",
      memberId: null,
      displayName: null,
    };
  }

  const memberId = parseMemberComposeId(rawMemberId);
  if (!memberId) {
    return {
      ok: false,
      code: "invalid_member",
      memberId: null,
      displayName: null,
    };
  }

  const selection = memberComposeSelection(memberId);
  const preview = await previewCommunicationRecipients({
    category: "operational",
    replyMode: "reply_enabled",
    selection,
  });

  if (!preview.ok || !("preview" in preview)) {
    const previewCode = "code" in preview ? preview.code : "load_failed";
    const code =
      previewCode === "no_club"
        ? "no_club"
        : previewCode === "cross_club" || previewCode === "invalid_selection"
          ? "not_found"
          : "load_failed";
    return {
      ok: false,
      code,
      memberId,
      displayName: null,
    };
  }

  const recipient = preview.preview.recipients.find(
    (row) => row.sourceKind === "member" && row.memberId === memberId
  );
  if (!recipient || !memberComposeSelectionIsIsolated(selection, memberId)) {
    return {
      ok: false,
      code: "not_found",
      memberId,
      displayName: null,
    };
  }

  if (
    recipient.classification === "missing_email" ||
    recipient.classification === "invalid_email"
  ) {
    return {
      ok: false,
      code: recipient.classification,
      memberId,
      displayName: recipient.displayName,
    };
  }

  if (!recipient.emailNormalized) {
    return {
      ok: false,
      code: "missing_email",
      memberId,
      displayName: recipient.displayName,
    };
  }

  return {
    ok: true,
    memberId,
    displayName: recipient.displayName,
    email: recipient.emailNormalized,
    selection,
  };
}
