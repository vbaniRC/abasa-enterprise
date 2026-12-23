"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  changeMemberParentRelation,
  linkMemberParent,
  unlinkMemberParent,
} from "@/app/dashboard/members/_lib/member-parents-actions";
import { searchClubMembersForParent } from "@/app/dashboard/parents/_lib/parent-management-actions";
import {
  PARENT_RELATION_FORM_OPTIONS,
  PARENT_RELATION_OPTIONS,
  parentRelationLabel,
  type ParentRelation,
} from "@/app/dashboard/parents/_lib/parent-input";

type LinkedChild = {
  memberId: number;
  firstName: string;
  lastName: string;
  relation: string | null;
};

function relationOptions(current: string | null) {
  if (
    current &&
    !PARENT_RELATION_FORM_OPTIONS.some((option) => option.value === current)
  ) {
    const legacy = PARENT_RELATION_OPTIONS.find((option) => option.value === current);
    return legacy ? [...PARENT_RELATION_FORM_OPTIONS, legacy] : PARENT_RELATION_FORM_OPTIONS;
  }

  return PARENT_RELATION_FORM_OPTIONS;
}

export function ParentChildrenManager({
  parentId,
  linkedMembers,
  canWrite,
}: {
  parentId: number;
  linkedMembers: LinkedChild[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [relation, setRelation] = useState<ParentRelation>("mother");
  const [results, setResults] = useState<Array<{ id: number; firstName: string; lastName: string }>>([]);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {linkedMembers.length === 0 ? (
        <p className="text-sm text-content-subtle">No linked children in this club.</p>
      ) : (
        <ul className="space-y-3">
          {linkedMembers.map((member) => (
            <li key={member.memberId} className="rounded-2xl border border-panel px-3 py-3">
              <Link href={`/dashboard/members/${member.memberId}`} className={ui.link}>
                {member.firstName} {member.lastName}
              </Link>
              <p className="text-sm text-content-muted">{parentRelationLabel(member.relation)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <select
                  className={ui.input}
                  defaultValue={member.relation ?? "mother"}
                  disabled={!canWrite}
                  onChange={(event) => {
                    void changeMemberParentRelation(
                      member.memberId,
                      parentId,
                      event.target.value
                    ).then((result) => {
                      setMessage(result.message);
                      router.refresh();
                    });
                  }}
                >
                  {relationOptions(member.relation).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={ui.btnSecondary}
                  disabled={!canWrite}
                  onClick={() => {
                    void unlinkMemberParent(member.memberId, parentId).then((result) => {
                      setMessage(result.message);
                      router.refresh();
                    });
                  }}
                >
                  Unlink child
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void searchClubMembersForParent(query).then((result) => {
            if (result.ok === false) {
              setMessage(result.message);
              setResults([]);
              return;
            }
            setResults(result.members);
          });
        }}
      >
        <label className={ui.label} htmlFor="link-child-search">
          Link child
        </label>
        <input
          id="link-child-search"
          className={ui.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search this club by child name"
        />
        <select
          className={ui.input}
          value={relation}
          onChange={(event) => setRelation(event.target.value as ParentRelation)}
        >
          {PARENT_RELATION_FORM_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button type="submit" className={ui.btnSecondary}>
          Search children
        </button>
      </form>
      <ul className="space-y-2">
        {results.map((member) => (
          <li key={member.id} className="flex items-center justify-between gap-3">
            <span>
              {member.firstName} {member.lastName}
            </span>
            <button
              type="button"
              className={ui.btnPrimary}
              disabled={!canWrite}
              onClick={() => {
                void linkMemberParent(member.id, parentId, relation).then((result) => {
                  setMessage(result.message);
                  router.refresh();
                });
              }}
            >
              Link child
            </button>
          </li>
        ))}
      </ul>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </div>
  );
}
