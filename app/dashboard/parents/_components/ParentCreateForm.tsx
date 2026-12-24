"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { linkMemberParent } from "@/app/dashboard/members/_lib/member-parents-actions";
import {
  createParentAndLink,
  createParentContact,
  previewParentCreateChildren,
  previewParentCreateDuplicates,
  searchClubMembersForParent,
} from "@/app/dashboard/parents/_lib/parent-management-actions";
import type {
  ParentCreateCandidate,
  ParentCreateDuplicateKind,
} from "@/app/dashboard/parents/_lib/parent-create-duplicates";
import { PARENT_CREATION_UNAVAILABLE_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import {
  PARENT_RELATION_FORM_OPTIONS,
  isFailure,
  parseParentContact,
  reliableParentPhoneKey,
  type ParentRelation,
} from "@/app/dashboard/parents/_lib/parent-input";

type SelectedChild = {
  id: number;
  firstName: string;
  lastName: string;
  relation: ParentRelation;
};

export function ParentCreateForm({
  canWrite,
  canCreateAndLink,
}: {
  canWrite: boolean;
  canCreateAndLink: boolean;
}) {
  const router = useRouter();
  const submitting = useRef(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [childQuery, setChildQuery] = useState("");
  const [childResults, setChildResults] = useState<
    Array<{ id: number; firstName: string; lastName: string }>
  >([]);
  const [selectedChildren, setSelectedChildren] = useState<SelectedChild[]>([]);
  const [confirmedPhone, setConfirmedPhone] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ParentCreateCandidate[]>([]);
  const [duplicateKind, setDuplicateKind] = useState<ParentCreateDuplicateKind>("new");
  const [savedParentId, setSavedParentId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(
    canWrite ? null : PARENT_CREATION_UNAVAILABLE_MESSAGE
  );
  const sharedPhoneConfirmed =
    confirmedPhone !== null &&
    reliableParentPhoneKey(confirmedPhone) === reliableParentPhoneKey(phone);

  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [isPending, startTransition] = useTransition();
  const formLocked = busy || isPending || savedParentId !== null;

  function resetDuplicateState() {
    setConfirmedPhone(null);
    setCandidates([]);
    setDuplicateKind("new");
  }

  function validateFields() {
    const parsed = parseParentContact(
      { firstName, lastName, email, phone },
      "session"
    );
    if (isFailure(parsed)) {
      setFieldErrors([parsed.message]);
      return null;
    }
    setFieldErrors([]);
    return parsed.contact;
  }

  function searchChildren() {
    if (formLocked) return;
    setBusy(true);
    startTransition(() => {
      void searchClubMembersForParent(childQuery)
        .then((result) => {
          if (isFailure(result)) {
            setMessage(result.message);
            setChildResults([]);
            return;
          }
          setChildResults(result.members);
        })
        .catch(() => {
          setMessage("Unable to search members.");
          setChildResults([]);
        })
        .finally(() => {
          setBusy(false);
        });
    });
  }

  function addChild(member: { id: number; firstName: string; lastName: string }) {
    if (formLocked) return;
    setSelectedChildren((current) => {
      if (current.some((child) => child.id === member.id)) return current;
      return [...current, { ...member, relation: "mother" }];
    });
  }

  async function linkSelectedChildren(parentId: number, children: SelectedChild[]) {
    try {
      for (const child of children) {
        const linked = await linkMemberParent(child.id, parentId, child.relation);
        if (!linked.ok) {
          return linked.message;
        }
      }
      return null;
    } catch {
      return "Unable to link parent.";
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const contact = validateFields();
    if (!contact) return;

    if (!canWrite) {
      setMessage(PARENT_CREATION_UNAVAILABLE_MESSAGE);
      return;
    }

    if (savedParentId) {
      setMessage("Parent already saved. Open the saved parent profile to finish linking.");
      return;
    }

    if (formLocked || submitting.current) {
      return;
    }

    submitting.current = true;
    setBusy(true);

    startTransition(() => {
      void (async () => {
        let createdParentId: number | null = null;
        try {
          const preview = await previewParentCreateDuplicates({
            email: contact.email,
            phone: contact.phone,
          });

          if (isFailure(preview)) {
            setMessage(preview.message);
            return;
          }

          setCandidates(preview.candidates);
          setDuplicateKind(preview.kind);

          if (preview.kind === "existing" || preview.kind === "identity_conflict") {
            setMessage(preview.message);
            return;
          }

          if (preview.kind === "possible_duplicate" && !sharedPhoneConfirmed) {
            setMessage(preview.message);
            return;
          }

          if (selectedChildren.length > 0) {
            const childrenReady = await previewParentCreateChildren(
              selectedChildren.map((child) => child.id)
            );
            if (isFailure(childrenReady)) {
              setMessage(childrenReady.message);
              return;
            }
          }

          if (selectedChildren.length === 1 && canCreateAndLink) {
            const created = await createParentAndLink({
              memberId: selectedChildren[0].id,
              firstName: contact.firstName,
              lastName: contact.lastName,
              email: contact.email,
              phone: contact.phone,
              relation: selectedChildren[0].relation,
              sharedPhoneConfirmed,
              sharedPhoneConfirmedPhone: confirmedPhone,
            });
            setMessage(created.message);
            if (created.candidates) {
              setCandidates(created.candidates);
              setDuplicateKind(created.duplicateKind ?? "possible_duplicate");
            }
            if (created.ok && created.parentId) {
              createdParentId = created.parentId;
              router.push(`/dashboard/parents/${created.parentId}`);
              router.refresh();
            }
            return;
          }

          const created = await createParentContact({
            firstName: contact.firstName,
            lastName: contact.lastName,
            email: contact.email,
            phone: contact.phone,
            sharedPhoneConfirmed,
            sharedPhoneConfirmedPhone: confirmedPhone,
          });
          setMessage(created.message);

          if (!created.ok || !created.parentId) {
            if (created.candidates) {
              setCandidates(created.candidates);
              setDuplicateKind(created.duplicateKind ?? "possible_duplicate");
            }
            return;
          }

          createdParentId = created.parentId;

          if (selectedChildren.length > 0) {
            const linkError = await linkSelectedChildren(
              created.parentId,
              selectedChildren
            );
            if (linkError) {
              setSavedParentId(created.parentId);
              setCandidates([]);
              setDuplicateKind("new");
              setMessage(
                `Parent saved. Linking a child did not finish: ${linkError}`
              );
              return;
            }
          }

          router.push(`/dashboard/parents/${created.parentId}`);
        } catch {
          if (createdParentId) {
            setSavedParentId(createdParentId);
            setCandidates([]);
            setDuplicateKind("new");
            setMessage("Parent saved. Linking a child did not finish.");
          } else {
            setMessage("Unable to save parent.");
          }
        } finally {
          submitting.current = false;
          setBusy(false);
        }
      })();
    });
  }

  async function applyExistingParent(parentId: number) {
    if (savedParentId) {
      setMessage("Parent already saved. Open the saved parent profile to finish linking.");
      return;
    }

    if (!canWrite) {
      setMessage(PARENT_CREATION_UNAVAILABLE_MESSAGE);
      router.push(`/dashboard/parents/${parentId}`);
      return;
    }

    if (formLocked || submitting.current) {
      return;
    }

    if (selectedChildren.length === 0) {
      router.push(`/dashboard/parents/${parentId}`);
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      const linkError = await linkSelectedChildren(parentId, selectedChildren);
      if (linkError) {
        setMessage(linkError);
        return;
      }

      router.push(`/dashboard/parents/${parentId}`);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={ui.label} htmlFor="new-parent-first">
            First Name
          </label>
          <input
            id="new-parent-first"
            name="firstName"
            className={ui.input}
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            autoComplete="given-name"
            disabled={formLocked}
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="new-parent-last">
            Last Name
          </label>
          <input
            id="new-parent-last"
            name="lastName"
            className={ui.input}
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
            autoComplete="family-name"
            disabled={formLocked}
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="new-parent-email">
            Email (optional)
          </label>
          <input
            id="new-parent-email"
            name="email"
            type="text"
            inputMode="email"
            className={ui.input}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              resetDuplicateState();
            }}
            autoComplete="email"
            disabled={formLocked}
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="new-parent-phone">
            Phone (optional)
          </label>
          <input
            id="new-parent-phone"
            name="phone"
            className={ui.input}
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              resetDuplicateState();
            }}
            autoComplete="tel"
            disabled={formLocked}
          />
        </div>
      </div>

      <section className="space-y-3 rounded-2xl border border-panel p-4">
        <h3 className="text-base font-semibold text-heading">Link to a child (optional)</h3>
        <p className="text-sm text-content-muted">
          Search existing members in this club. A parent can be saved without a linked child.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className={ui.label} htmlFor="new-parent-child-search">
              Search members
            </label>
            <input
              id="new-parent-child-search"
              className={ui.input}
              value={childQuery}
              onChange={(event) => setChildQuery(event.target.value)}
              autoComplete="off"
              disabled={formLocked}
            />
          </div>
          <button
            type="button"
            className={ui.btnSecondary}
            onClick={searchChildren}
            disabled={formLocked}
          >
            Search
          </button>
        </div>
        {childResults.length > 0 ? (
          <ul className="space-y-2">
            {childResults.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-3">
                <span className="text-sm text-heading">
                  {member.firstName} {member.lastName}
                </span>
                <button
                  type="button"
                  className={ui.btnSecondary}
                  onClick={() => addChild(member)}
                  disabled={formLocked}
                >
                  Select child
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {selectedChildren.length > 0 ? (
          <ul className="space-y-3">
            {selectedChildren.map((child) => (
              <li key={child.id} className="rounded-2xl border border-panel px-3 py-3">
                <p className="text-sm font-medium text-heading">
                  {child.firstName} {child.lastName}
                </p>
                <label className={ui.label} htmlFor={`new-parent-relation-${child.id}`}>
                  Relationship
                </label>
                <select
                  id={`new-parent-relation-${child.id}`}
                  className={ui.input}
                  value={child.relation}
                  disabled={formLocked}
                  onChange={(event) => {
                    const relation = event.target.value as ParentRelation;
                    setSelectedChildren((current) =>
                      current.map((item) =>
                        item.id === child.id ? { ...item, relation } : item
                      )
                    );
                  }}
                >
                  {PARENT_RELATION_FORM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={`${ui.link} mt-2`}
                  disabled={formLocked}
                  onClick={() =>
                    setSelectedChildren((current) =>
                      current.filter((item) => item.id !== child.id)
                    )
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {candidates.length > 0 ? (
        <section className="space-y-3 rounded-2xl border border-panel p-4">
          <h3 className="text-base font-semibold text-heading">Existing parent profiles</h3>
          <ul className="space-y-2">
            {candidates.map((candidate) => (
              <li key={candidate.id} className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-heading">
                  {candidate.firstName} {candidate.lastName}
                  {candidate.email ? ` · ${candidate.email}` : ""}
                  {candidate.phone ? ` · ${candidate.phone}` : ""}
                </span>
                <button
                  type="button"
                  className={ui.btnSecondary}
                  disabled={formLocked}
                  onClick={() => {
                    void applyExistingParent(candidate.id);
                  }}
                >
                  Use existing profile
                </button>
              </li>
            ))}
          </ul>
          {duplicateKind === "possible_duplicate" ? (
            <label className="flex items-start gap-2 text-sm text-content">
              <input
                type="checkbox"
                checked={sharedPhoneConfirmed}
                disabled={formLocked}
                onChange={(event) =>
                  setConfirmedPhone(event.target.checked ? phone : null)
                }
              />
              <span>
                This is a shared family phone. Create a new parent profile.
              </span>
            </label>
          ) : null}
        </section>
      ) : null}

      {fieldErrors.length > 0 ? (
        <ul className="space-y-1 text-sm text-danger" role="alert">
          {fieldErrors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          className={ui.btnPrimary}
          disabled={!canWrite || formLocked}
        >
          Save Parent
        </button>
        <Link href="/dashboard/parents" className={ui.btnSecondary}>
          Cancel
        </Link>
      </div>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
      {savedParentId ? (
        <p className="text-sm">
          <Link href={`/dashboard/parents/${savedParentId}`} className={ui.link}>
            Open saved parent profile
          </Link>
        </p>
      ) : null}
    </form>
  );
}
