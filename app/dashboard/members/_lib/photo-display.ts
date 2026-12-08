import "server-only";

import {
  createMemberPhotoSignedUrl,
  createMemberPhotoSignedUrls,
} from "@/app/dashboard/members/_lib/photos";
import { createMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import type { MemberRecord } from "@/app/dashboard/members/_lib/types";

export type MemberWithPhotoUrl = MemberRecord & {
  photoUrl: string | null;
};

export async function withMemberPhotoUrls(
  members: MemberRecord[]
): Promise<MemberWithPhotoUrl[]> {
  const storage = createMembersAuthClient();
  const urlByPath = await createMemberPhotoSignedUrls(
    storage,
    members.map((member) => member.photo_path)
  );

  return members.map((member) => ({
    ...member,
    photoUrl: member.photo_path
      ? urlByPath.get(member.photo_path) ?? null
      : null,
  }));
}

export async function withMemberPhotoUrl(
  member: MemberRecord
): Promise<MemberWithPhotoUrl> {
  const storage = createMembersAuthClient();
  const photoUrl = await createMemberPhotoSignedUrl(
    storage,
    member.photo_path
  );

  return {
    ...member,
    photoUrl,
  };
}
