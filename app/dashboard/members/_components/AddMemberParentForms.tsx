"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { linkMemberParent } from "@/app/dashboard/members/_lib/member-parents-actions";
import {
  createParentAndLink,
  searchClubParents,
} from "@/app/dashboard/parents/_lib/parent-management-actions";
import {
  CREATE_AND_LINK_BLOCKED_MESSAGE,
  PARENT_MANAGEMENT_PREPARED_MESSAGE,
} from "@/app/dashboard/parents/_lib/parent-management-gate";
import {
  isFailure,
  PARENT_RELATION_OPTIONS,
  type ParentRelation,
} from "@/app/dashboard/parents/_lib/parent-input";

type AddMemberParentFormsProps = {
  memberId: number;
  canWrite: boolean;
  canSearch: boolean;
  canCreate: boolean;
};

export function AddMemberParentForms({
  memberId,
  canWrite,
  canSearch,
  canCreate,
}: AddMemberParentFormsProps) {
  const [query, setQuery] = useState("");
  const [relation, setRelation] = useState<ParentRelation>("mother");
  const [results, setResults] = useState<
    Array<{
      id: number;
      firstName: string;
      lastName: string;
      email: string | null;
      phone: string | null;
    }>
  >([]);
  const [message, setMessage] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const searchGeneration = useRef(0);
  const router = useRouter();

  function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSearch) {
      return;
    }

    const generation = searchGeneration.current + 1;
    searchGeneration.current = generation;
    const term = query;
    setIsSearching(true);

    void searchClubParents(term)
      .then((result) => {
        if (generation !== searchGeneration.current) {
          return;
        }

        if (isFailure(result)) {
          setResults([]);
          setMessage(result.message);
          return;
        }

        setResults(result.parents);
        setMessage(
          result.parents.length === 0 ? "No matching parents in this club." : null
        );
      })
      .catch(() => {
        if (generation !== searchGeneration.current) {
          return;
        }

        setResults([]);
        setMessage("Parent search failed. Refresh and try again.");
      })
      .finally(() => {
        if (generation === searchGeneration.current) {
          setIsSearching(false);
        }
      });
  }

  function link(parentId: number) {
    if (!canWrite || isLinking) {
      return;
    }

    setIsLinking(true);

    void linkMemberParent(memberId, parentId, relation)
      .then((result) => {
        setMessage(result.message);

        if (result.ok) {
          router.refresh();
        }
      })
      .catch(() => {
        setMessage("Could not link this parent. Refresh and try again.");
      })
      .finally(() => {
        setIsLinking(false);
      });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="text-lg font-semibold text-heading">Link existing parent</h2>
        <p className="mt-1 text-sm text-content-muted">
          Search this club by name or email, then link the parent to this member.
        </p>
        {!canWrite ? (
          <p className="mt-3 text-sm text-content-muted">
            {PARENT_MANAGEMENT_PREPARED_MESSAGE}
          </p>
        ) : null}
        <form onSubmit={search} className="mt-4 space-y-3">
          <div>
            <label className={ui.label} htmlFor="parent-search">
              Name or email
            </label>
            <input
              id="parent-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={ui.input}
              disabled={!canSearch || isSearching}
              autoComplete="off"
            />
          </div>
          <div>
            <label className={ui.label} htmlFor="parent-relation">
              Relationship
            </label>
            <select
              id="parent-relation"
              value={relation}
              onChange={(event) => setRelation(event.target.value as ParentRelation)}
              className={ui.input}
              disabled={!canWrite || isLinking}
            >
              {PARENT_RELATION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className={ui.btnSecondary}
            disabled={!canSearch || isSearching}
          >
            Search
          </button>
        </form>
        <ul className="mt-4 space-y-2">
          {results.map((parent) => (
            <li
              key={parent.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-panel px-3 py-2"
            >
              <div>
                <p className="font-medium text-heading">
                  {parent.firstName} {parent.lastName}
                </p>
                <p className="text-sm text-content-muted">{parent.email || "No email"}</p>
              </div>
              <button
                type="button"
                className={ui.btnPrimary}
                disabled={!canWrite || isLinking}
                onClick={() => link(parent.id)}
              >
                Link
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-3xl border border-panel bg-panel p-4 shadow-panel">
        <h2 className="text-lg font-semibold text-heading">Create parent and link</h2>
        <p className="mt-1 text-sm text-content-muted">
          {canCreate
            ? "Create a parent profile and link it to this member."
            : canWrite
              ? CREATE_AND_LINK_BLOCKED_MESSAGE
              : PARENT_MANAGEMENT_PREPARED_MESSAGE}
        </p>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canCreate) {
              return;
            }
            const form = new FormData(event.currentTarget);
            void createParentAndLink({
              memberId,
              firstName: form.get("firstName"),
              lastName: form.get("lastName"),
              email: form.get("email"),
              phone: form.get("phone"),
              relation,
            }).then((result) => {
              setMessage(result.message);
              if (result.ok) {
                router.refresh();
              }
            });
          }}
        >
          <fieldset disabled={!canCreate} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={ui.label} htmlFor="new-parent-first">
                  First name
                </label>
                <input id="new-parent-first" name="firstName" className={ui.input} autoComplete="off" />
              </div>
              <div>
                <label className={ui.label} htmlFor="new-parent-last">
                  Last name
                </label>
                <input id="new-parent-last" name="lastName" className={ui.input} autoComplete="off" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={ui.label} htmlFor="new-parent-email">
                  Email (optional)
                </label>
                <input
                  id="new-parent-email"
                  name="email"
                  type="email"
                  className={ui.input}
                  autoComplete="off"
                />
              </div>
              <div>
                <label className={ui.label} htmlFor="new-parent-phone">
                  Phone (optional)
                </label>
                <input id="new-parent-phone" name="phone" className={ui.input} autoComplete="off" />
              </div>
            </div>
            <button type="submit" className={ui.btnPrimary} disabled={!canCreate}>
              Save parent
            </button>
          </fieldset>
        </form>
      </section>

      {message ? (
        <p className="lg:col-span-2 rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-content-muted">
          {message}
        </p>
      ) : null}
    </div>
  );
}
