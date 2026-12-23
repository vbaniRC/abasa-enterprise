import {
  normalizeParentEmail,
  parseParentRelation,
  reliableParentPhoneKey,
  splitParentFullName,
  type ParentRelation,
} from "./parent-input";

export type ParentNameOrder = "given-first" | "surname-first";

export type ParentNameCandidate = {
  order: ParentNameOrder;
  firstName: string;
  lastName: string;
};

export type ParentImportChild = {
  id: number;
  firstName: string;
  lastName: string;
  email: string | null;
  externalCode: string | null;
  oib: string | null;
};

export type ParentImportParent = {
  id: number;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
};

export type ParentImportLink = {
  memberId: number;
  parentId: number;
};

export type ParentImportRowInput = {
  rowNumber: number;
  childFirstName: string;
  childLastName: string;
  childFullName: string;
  childEmail: string;
  childPhone: string;
  childExternalCode: string;
  childOib: string;
  parent1FullName: string;
  parent1SurnameFirst: boolean;
  parent1Email: string;
  parent1Phone: string;
  parent1Relationship: string;
  parent2FullName: string;
  parent2SurnameFirst: boolean;
  parent2Email: string;
  parent2Phone: string;
  parent2Relationship: string;
};

export type ParentSlotPlan = {
  slot: 1 | 2;
  empty: boolean;
  invalid: string | null;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  relation: ParentRelation | null;
  existingCandidates: ParentImportParent[];
  duplicateWarning: boolean;
  needsNameResolution: boolean;
  nameCandidates: ParentNameCandidate[];
  emailMatches: ParentImportParent[];
  phoneMatches: ParentImportParent[];
  identityKind: "new" | "existing" | "possible_duplicate" | "identity_conflict";
  earlierRows: Array<{ rowNumber: number; slot: 1 | 2; fullName: string; reason: "email" | "phone" }>;
};

export type ParentImportRowPlan = {
  rowNumber: number;
  childLabel: string;
  childStatus: "matched" | "unmatched" | "ambiguous" | "invalid";
  matchedChild: ParentImportChild | null;
  childCandidates: ParentImportChild[];
  parents: [ParentSlotPlan, ParentSlotPlan];
  conflicts: string[];
};

export type ParentImportPreview = {
  processedRows: number;
  matchedChildren: number;
  unmatchedChildren: number;
  newParentCandidates: number;
  existingParentCandidates: number;
  possibleDuplicates: number;
  conflicts: number;
  invalidRows: number;
  rows: ParentImportRowPlan[];
};

export type ParentSlotResolution = {
  action?: "skip" | "link" | "create" | "reuse";
  parentId?: number;
  fromRow?: number;
  fromSlot?: 1 | 2;
  firstName?: string;
  lastName?: string;
  nameConfirmed?: boolean;
  sharedContactConfirmed?: boolean;
};

export type ParentImportResolution = {
  rowNumber: number;
  skipRow?: boolean;
  memberId?: number;
  parent1?: ParentSlotResolution;
  parent2?: ParentSlotResolution;
};

function clean(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

const MULTI_PARENT_SEPARATOR = /\s+i\s+|[,;/&]|\s+and\s+/i;
const NAME_CONTROL = /[\u0000-\u001F]/;

export const PARENT_NAME_SINGLE_MESSAGE =
  "Enter the parent first name and last name, or skip this row.";
export const PARENT_NAME_CONFIRM_MESSAGE =
  "Confirm which part of the parent name is the surname.";

function nameTokens(fullName: string) {
  return clean(fullName).split(" ").filter(Boolean);
}

function uniqueCandidates(candidates: ParentNameCandidate[]) {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.firstName.toLowerCase()}\n${candidate.lastName.toLowerCase()}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function parentNameCandidates(fullName: string): ParentNameCandidate[] {
  const tokens = nameTokens(fullName);

  if (tokens.length === 2) {
    const first = tokens[0] ?? "";
    const second = tokens[1] ?? "";
    return uniqueCandidates([
      { order: "given-first", firstName: first, lastName: second },
      { order: "surname-first", firstName: second, lastName: first },
    ]);
  }

  if (tokens.length === 3) {
    const first = tokens[0] ?? "";
    const second = tokens[1] ?? "";
    const third = tokens[2] ?? "";
    return uniqueCandidates([
      { order: "given-first", firstName: `${first} ${second}`, lastName: third },
      { order: "surname-first", firstName: `${second} ${third}`, lastName: first },
    ]);
  }

  return [];
}

function orderedNameCandidates(fullName: string, surnameFirst: boolean) {
  const candidates = parentNameCandidates(fullName);
  if (!surnameFirst) {
    return candidates;
  }

  return [...candidates].sort(
    (left, right) =>
      Number(right.order === "surname-first") - Number(left.order === "surname-first")
  );
}

function confirmedParentName(choice: ParentSlotResolution | undefined) {
  if (!choice?.nameConfirmed) {
    return null;
  }

  const firstName = clean(choice.firstName ?? "");
  const lastName = clean(choice.lastName ?? "");

  if (!firstName || !lastName) {
    return null;
  }

  if (firstName.length > 80 || lastName.length > 80) {
    return null;
  }

  if (NAME_CONTROL.test(firstName) || NAME_CONTROL.test(lastName)) {
    return null;
  }

  return { firstName, lastName };
}

function childName(row: ParentImportRowInput) {
  const first = clean(row.childFirstName);
  const last = clean(row.childLastName);

  if (first && last) {
    return { firstName: first, lastName: last };
  }

  const split = splitParentFullName(row.childFullName);

  if (split.ok) {
    return { firstName: split.firstName, lastName: split.lastName };
  }

  return null;
}

function matchChildren(row: ParentImportRowInput, children: ParentImportChild[]) {
  const code = clean(row.childExternalCode);
  const oib = clean(row.childOib);
  const email = normalizeParentEmail(row.childEmail);
  const name = childName(row);

  if (code) {
    return children.filter((child) => clean(child.externalCode ?? "") === code);
  }

  if (oib) {
    return children.filter((child) => clean(child.oib ?? "") === oib);
  }

  if (email) {
    return children.filter(
      (child) => normalizeParentEmail(child.email) === email
    );
  }

  if (!name) {
    return [];
  }

  return children.filter(
    (child) =>
      clean(child.firstName).toLowerCase() === name.firstName.toLowerCase() &&
      clean(child.lastName).toLowerCase() === name.lastName.toLowerCase()
  );
}

function parentCandidates(
  slot: {
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
  },
  parents: ParentImportParent[]
) {
  const email = normalizeParentEmail(slot.email);
  const phone = reliableParentPhoneKey(slot.phone);

  return parents.filter((parent) => {
    const sameEmail =
      email != null && normalizeParentEmail(parent.email) === email;
    const samePhone =
      phone != null && reliableParentPhoneKey(parent.phone) === phone;
    // A shared name is not enough to treat two parent records as the same person.
    return sameEmail || samePhone;
  });
}

function contactMatches(
  slot: { email: string | null; phone: string | null },
  parents: ParentImportParent[]
) {
  const email = normalizeParentEmail(slot.email);
  const phone = reliableParentPhoneKey(slot.phone);

  return {
    emailMatches: email
      ? parents.filter((parent) => normalizeParentEmail(parent.email) === email)
      : [],
    phoneMatches: phone
      ? parents.filter((parent) => reliableParentPhoneKey(parent.phone) === phone)
      : [],
  };
}

function identityKindFor(emailMatches: ParentImportParent[], phoneMatches: ParentImportParent[]) {
  if (emailMatches.length > 1) {
    return "identity_conflict" as const;
  }

  if (emailMatches.length === 1) {
    return "existing" as const;
  }

  if (phoneMatches.length > 0) {
    return "possible_duplicate" as const;
  }

  return "new" as const;
}

function planSlot(
  slot: 1 | 2,
  fullName: string,
  email: string,
  phone: string,
  relationship: string,
  parents: ParentImportParent[],
  surnameFirst = false
): ParentSlotPlan {
  const name = clean(fullName);
  const emailText = clean(email);
  const phoneText = phone.trim();
  const relationText = clean(relationship);

  if (!name && !emailText && !phoneText && !relationText) {
    return {
      slot,
      empty: true,
      invalid: null,
      fullName: "",
      firstName: null,
      lastName: null,
      email: null,
      phone: null,
      relation: null,
      existingCandidates: [],
      duplicateWarning: false,
      needsNameResolution: false,
      nameCandidates: [],
      emailMatches: [],
      phoneMatches: [],
      identityKind: "new",
      earlierRows: [],
    };
  }

  const tokens = name ? nameTokens(name) : [];
  const nameCandidates = name ? orderedNameCandidates(name, surnameFirst) : [];
  const relation = parseParentRelation(relationText);
  let invalid: string | null = null;
  let needsNameResolution = false;

  if (!name) {
    invalid = "Parent name is missing.";
  } else if (MULTI_PARENT_SEPARATOR.test(name)) {
    invalid = "Parent cell contains more than one name.";
  } else if (!relation) {
    invalid = "Choose Mother, Father, Legal Guardian, or Other Guardian.";
  } else if (emailText && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailText)) {
    invalid = "Enter a valid parent email or leave it blank.";
  } else if (tokens.length < 2) {
    needsNameResolution = true;
    invalid = PARENT_NAME_SINGLE_MESSAGE;
  } else {
    needsNameResolution = true;
    invalid = PARENT_NAME_CONFIRM_MESSAGE;
  }

  const planned = {
    firstName: null as string | null,
    lastName: null as string | null,
    email: emailText || null,
    phone: phoneText || null,
  };
  const contactReady =
    Boolean(relation) &&
    !(emailText && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailText)) &&
    Boolean(name) &&
    !MULTI_PARENT_SEPARATOR.test(name);
  const existingCandidates = contactReady ? parentCandidates(planned, parents) : [];
  const matches = contactReady ? contactMatches(planned, parents) : { emailMatches: [], phoneMatches: [] };

  return {
    slot,
    empty: false,
    invalid,
    fullName: name,
    firstName: planned.firstName,
    lastName: planned.lastName,
    email: planned.email,
    phone: planned.phone,
    relation,
    existingCandidates,
    duplicateWarning: existingCandidates.length > 1 || matches.emailMatches.length > 1,
    needsNameResolution,
    nameCandidates,
    emailMatches: matches.emailMatches,
    phoneMatches: matches.phoneMatches,
    identityKind: identityKindFor(matches.emailMatches, matches.phoneMatches),
    earlierRows: [],
  };
}

export function planParentImportRows(
  rows: ParentImportRowInput[],
  clubChildren: ParentImportChild[],
  clubParents: ParentImportParent[]
): ParentImportPreview {
  const planned = rows.map((row) => {
    const matches = matchChildren(row, clubChildren);
    const name = childName(row);
    const childLabel =
      [clean(row.childFirstName), clean(row.childLastName)].filter(Boolean).join(" ") ||
      clean(row.childFullName) ||
      clean(row.childExternalCode) ||
      clean(row.childOib) ||
      `Row ${row.rowNumber}`;
    const parents: [ParentSlotPlan, ParentSlotPlan] = [
      planSlot(
        1,
        row.parent1FullName,
        row.parent1Email,
        row.parent1Phone,
        row.parent1Relationship,
        clubParents,
        row.parent1SurnameFirst
      ),
      planSlot(
        2,
        row.parent2FullName,
        row.parent2Email,
        row.parent2Phone,
        row.parent2Relationship,
        clubParents,
        row.parent2SurnameFirst
      ),
    ];
    const conflicts: string[] = [];

    if (!name && !clean(row.childExternalCode) && !clean(row.childOib) && !clean(row.childEmail)) {
      conflicts.push("Child identification is missing.");
    }

    if (parents[0].empty && parents[1].empty) {
      conflicts.push("Parent details are missing.");
    }

    if (
      !parents[0].empty &&
      !parents[1].empty &&
      normalizeParentEmail(parents[0].email) &&
      normalizeParentEmail(parents[0].email) === normalizeParentEmail(parents[1].email)
    ) {
      conflicts.push("Parent 1 and Parent 2 use the same email.");
    }

    let childStatus: ParentImportRowPlan["childStatus"] = "unmatched";

    if (conflicts.includes("Child identification is missing.")) {
      childStatus = "invalid";
    } else if (matches.length === 1) {
      childStatus = "matched";
    } else if (matches.length > 1) {
      childStatus = "ambiguous";
    }

    return {
      rowNumber: row.rowNumber,
      childLabel,
      childStatus,
      matchedChild: matches.length === 1 ? matches[0] ?? null : null,
      childCandidates: matches,
      parents,
      conflicts,
    };
  });

  for (const row of planned) {
    for (const slot of row.parents) {
      if (slot.empty) {
        continue;
      }

      const email = normalizeParentEmail(slot.email);
      const phone = reliableParentPhoneKey(slot.phone);

      for (const earlier of planned) {
        if (earlier.rowNumber >= row.rowNumber) {
          break;
        }

        for (const earlierSlot of earlier.parents) {
          if (earlierSlot.empty) {
            continue;
          }

          const sameEmail =
            email != null && normalizeParentEmail(earlierSlot.email) === email;
          const samePhone =
            phone != null && reliableParentPhoneKey(earlierSlot.phone) === phone;

          if (!sameEmail && !samePhone) {
            continue;
          }

          slot.earlierRows.push({
            rowNumber: earlier.rowNumber,
            slot: earlierSlot.slot,
            fullName: earlierSlot.fullName,
            reason: sameEmail ? "email" : "phone",
          });
        }
      }

      if (slot.slot === 2 && !row.parents[0].empty) {
        const other = row.parents[0];
        const sameEmail =
          email != null && normalizeParentEmail(other.email) === email;
        const samePhone =
          phone != null && reliableParentPhoneKey(other.phone) === phone;

        if (sameEmail || samePhone) {
          slot.earlierRows.push({
            rowNumber: row.rowNumber,
            slot: 1,
            fullName: other.fullName,
            reason: sameEmail ? "email" : "phone",
          });
        }
      }

      if (slot.earlierRows.some((item) => item.reason === "email")) {
        row.conflicts.push(
          `Parent ${slot.slot} repeats an email from an earlier row. Resolve the identity before import.`
        );
      } else if (slot.earlierRows.some((item) => item.reason === "phone")) {
        row.conflicts.push(
          `Parent ${slot.slot} repeats a phone from an earlier row. Confirm whether this is the same parent.`
        );
      }

      if (slot.emailMatches.length > 1) {
        row.conflicts.push(
          `Parent ${slot.slot} matches more than one existing parent email. Choose the correct parent.`
        );
      }
    }
  }

  return {
    processedRows: planned.length,
    matchedChildren: planned.filter((row) => row.childStatus === "matched").length,
    unmatchedChildren: planned.filter((row) => row.childStatus === "unmatched").length,
    newParentCandidates: planned.reduce(
      (count, row) =>
        count +
        row.parents.filter(
          (slot) =>
            !slot.empty &&
            slot.existingCandidates.length === 0 &&
            slot.earlierRows.length === 0 &&
            (!slot.invalid || slot.invalid === PARENT_NAME_CONFIRM_MESSAGE)
        ).length,
      0
    ),
    existingParentCandidates: planned.reduce(
      (count, row) =>
        count +
        row.parents.filter((slot) => !slot.empty && slot.existingCandidates.length === 1).length,
      0
    ),
    possibleDuplicates: planned.reduce(
      (count, row) => count + row.parents.filter((slot) => slot.duplicateWarning).length,
      0
    ),
    conflicts: planned.reduce((count, row) => count + row.conflicts.length, 0),
    invalidRows: planned.filter(
      (row) =>
        row.childStatus === "invalid" || row.parents.some((slot) => Boolean(slot.invalid))
    ).length,
    rows: planned,
  };
}

export type ParentImportWrite =
  | {
      kind: "create_and_link";
      memberId: number;
      batchKey: string;
      firstName: string;
      lastName: string;
      email: string | null;
      phone: string | null;
      relation: ParentRelation;
      sharedContactConfirmed?: boolean;
    }
  | {
      kind: "link";
      memberId: number;
      parentId: number;
      relation: ParentRelation;
    }
  | {
      kind: "link_batch";
      memberId: number;
      batchKey: string;
      relation: ParentRelation;
    }
  | {
      kind: "skip";
      rowNumber: number;
      reason: string;
    };

export function buildParentImportWrites(
  preview: ParentImportPreview,
  resolutions: ParentImportResolution[],
  existingLinks: ParentImportLink[],
  activeLimit = 2,
  clubChildIds: number[] = preview.rows.flatMap((row) =>
    row.childCandidates.map((child) => child.id)
  )
): { ok: true; writes: ParentImportWrite[] } | { ok: false; message: string } {
  const writes: ParentImportWrite[] = [];
  const links = existingLinks.map((link) => ({ ...link }));
  const resolutionByRow = new Map(resolutions.map((item) => [item.rowNumber, item]));
  const clubChildren = new Set(clubChildIds);
  const createdSlots = new Map<string, { parentId?: number; batchKey?: string }>();
  const createdEmails = new Set<string>();
  const batchLinks = new Set<string>();

  for (const row of preview.rows) {
    const resolution = resolutionByRow.get(row.rowNumber);

    if (resolution?.skipRow) {
      writes.push({ kind: "skip", rowNumber: row.rowNumber, reason: "Skipped by manager." });
      continue;
    }

    if (unresolvedConflicts(row, resolution, resolutions).length > 0) {
      return { ok: false, message: `Resolve the conflict on row ${row.rowNumber}.` };
    }

    const memberId = resolution?.memberId ?? row.matchedChild?.id ?? null;

    if (!memberId) {
      return { ok: false, message: `Confirm the child for row ${row.rowNumber}.` };
    }

    if (!clubChildren.has(memberId)) {
      return { ok: false, message: `Child selection for row ${row.rowNumber} is not in this club.` };
    }

    for (const slot of row.parents) {
      if (slot.empty) {
        continue;
      }

      const choice = slot.slot === 1 ? resolution?.parent1 : resolution?.parent2;
      const confirmedName = confirmedParentName(choice);

      if (slot.invalid && !slot.needsNameResolution) {
        return {
          ok: false,
          message: `Correct the parent details on row ${row.rowNumber}.`,
        };
      }

      if (!slot.relation) {
        return {
          ok: false,
          message: `Correct the parent details on row ${row.rowNumber}.`,
        };
      }

      if (!choice?.action) {
        return {
          ok: false,
          message: `Confirm Parent ${slot.slot} on row ${row.rowNumber}.`,
        };
      }

      if (choice.action === "skip") {
        writes.push({
          kind: "skip",
          rowNumber: row.rowNumber,
          reason: `Parent ${slot.slot} skipped.`,
        });
        continue;
      }

      const activeCount = links.filter((link) => link.memberId === memberId).length;

      if (choice.action === "reuse") {
        const source = createdSlots.get(`${choice.fromRow}:${choice.fromSlot}`);

        if (!source) {
          return {
            ok: false,
            message: `Reuse a parent already confirmed earlier in this import for row ${row.rowNumber}.`,
          };
        }

        if (
          (source.parentId &&
            links.some((link) => link.memberId === memberId && link.parentId === source.parentId)) ||
          (source.batchKey && batchLinks.has(`${memberId}:${source.batchKey}`))
        ) {
          writes.push({
            kind: "skip",
            rowNumber: row.rowNumber,
            reason: "Relationship already exists.",
          });
          createdSlots.set(`${row.rowNumber}:${slot.slot}`, source);
          continue;
        }

        if (activeCount >= activeLimit) {
          return {
            ok: false,
            message: `Row ${row.rowNumber} would exceed the active parent limit.`,
          };
        }

        if (source.parentId) {
          links.push({ memberId, parentId: source.parentId });
          writes.push({
            kind: "link",
            memberId,
            parentId: source.parentId,
            relation: slot.relation,
          });
        } else if (source.batchKey) {
          links.push({ memberId, parentId: -1 * (writes.length + 1) });
          batchLinks.add(`${memberId}:${source.batchKey}`);
          writes.push({
            kind: "link_batch",
            memberId,
            batchKey: source.batchKey,
            relation: slot.relation,
          });
        }

        createdSlots.set(`${row.rowNumber}:${slot.slot}`, source);
        continue;
      }

      if (choice.action === "link") {
        const parentId = choice.parentId;

        if (!parentId || !slot.existingCandidates.some((parent) => parent.id === parentId)) {
          return {
            ok: false,
            message: `Select an existing parent from this club for row ${row.rowNumber}.`,
          };
        }

        if (links.some((link) => link.memberId === memberId && link.parentId === parentId)) {
          writes.push({
            kind: "skip",
            rowNumber: row.rowNumber,
            reason: "Relationship already exists.",
          });
          createdSlots.set(`${row.rowNumber}:${slot.slot}`, { parentId });
          continue;
        }

        if (activeCount >= activeLimit) {
          return {
            ok: false,
            message: `Row ${row.rowNumber} would exceed the active parent limit.`,
          };
        }

        links.push({ memberId, parentId });
        writes.push({
          kind: "link",
          memberId,
          parentId,
          relation: slot.relation,
        });
        createdSlots.set(`${row.rowNumber}:${slot.slot}`, { parentId });
        continue;
      }

      if (!confirmedName) {
        return {
          ok: false,
          message: `Confirm the parent first name and last name on row ${row.rowNumber}.`,
        };
      }

      if (slot.emailMatches.length > 0) {
        return {
          ok: false,
          message: `Row ${row.rowNumber} matches an existing parent email. Use the existing parent or run preview again.`,
        };
      }

      if (
        activeEarlierMatches(slot, resolutions, "email").length > 0 &&
        choice.action === "create"
      ) {
        return {
          ok: false,
          message: `Row ${row.rowNumber} repeats an earlier parent email. Use the parent from that row or skip.`,
        };
      }

      const phoneMatched =
        slot.phoneMatches.length > 0 || activeEarlierMatches(slot, resolutions, "phone").length > 0;

      if (phoneMatched && choice.sharedContactConfirmed !== true) {
        return {
          ok: false,
          message: `Row ${row.rowNumber} matches an existing parent phone. Confirm the identity before creating another parent.`,
        };
      }

      const email = normalizeParentEmail(slot.email);
      const emailTaken = email != null && createdEmails.has(email);

      if (emailTaken) {
        return {
          ok: false,
          message: `Row ${row.rowNumber} matches an existing parent email. Select that parent instead of creating another.`,
        };
      }

      if (activeCount >= activeLimit) {
        return {
          ok: false,
          message: `Row ${row.rowNumber} would exceed the active parent limit.`,
        };
      }

      const batchKey = `${row.rowNumber}:${slot.slot}`;
      const provisionalId = -1 * (writes.length + 1);
      links.push({ memberId, parentId: provisionalId });
      writes.push({
        kind: "create_and_link",
        memberId,
        batchKey,
        firstName: confirmedName.firstName,
        lastName: confirmedName.lastName,
        email: slot.email,
        phone: slot.phone,
        relation: slot.relation,
        sharedContactConfirmed: choice.sharedContactConfirmed === true,
      });
      createdSlots.set(`${row.rowNumber}:${slot.slot}`, { batchKey });
      batchLinks.add(`${memberId}:${batchKey}`);
      if (email) {
        createdEmails.add(email);
      }
    }
  }

  return { ok: true, writes };
}

export function summarizeParentImportWrites(writes: ParentImportWrite[]) {
  const seenParents = new Set<string>();
  let reusedParents = 0;

  for (const write of writes) {
    const key =
      write.kind === "create_and_link" || write.kind === "link_batch"
        ? `batch:${write.batchKey}`
        : write.kind === "link"
          ? `id:${write.parentId}`
          : null;

    if (!key) {
      continue;
    }

    if (seenParents.has(key)) {
      reusedParents += 1;
    } else {
      seenParents.add(key);
    }
  }

  return {
    newParents: writes.filter((write) => write.kind === "create_and_link").length,
    newLinks: writes.filter((write) => write.kind === "link" || write.kind === "link_batch" || write.kind === "create_and_link").length,
    reusedParents,
    skipped: writes.filter((write) => write.kind === "skip").length,
  };
}

function slotSkipped(
  resolutions: ParentImportResolution[],
  rowNumber: number,
  slot: 1 | 2
) {
  const resolution = resolutions.find((item) => item.rowNumber === rowNumber);

  if (!resolution || resolution.skipRow) {
    return Boolean(resolution?.skipRow);
  }

  const choice = slot === 2 ? resolution.parent2 : resolution.parent1;
  return choice?.action === "skip";
}

function activeEarlierMatches(
  slot: ParentSlotPlan,
  resolutions: ParentImportResolution[],
  reason: "email" | "phone"
) {
  return slot.earlierRows.filter(
    (item) => item.reason === reason && !slotSkipped(resolutions, item.rowNumber, item.slot)
  );
}

function unresolvedConflicts(
  row: ParentImportRowPlan,
  resolution: ParentImportResolution | undefined,
  resolutions: ParentImportResolution[]
) {
  return row.conflicts.filter((conflict) => {
    if (conflict === "Child identification is missing.") {
      return !resolution?.memberId;
    }

    if (conflict === "Parent details are missing.") {
      return resolution?.parent1?.action !== "skip" && resolution?.parent2?.action !== "skip";
    }

    if (conflict === "Parent 1 and Parent 2 use the same email.") {
      return !(
        resolution?.parent1?.action === "skip" || resolution?.parent2?.action === "skip"
      );
    }

    const parentMatch = /^Parent ([12]) /.exec(conflict);
    if (parentMatch) {
      const choice = parentMatch[1] === "2" ? resolution?.parent2 : resolution?.parent1;
      if (conflict.includes("repeats an email")) {
        const slotPlan = parentMatch[1] === "2" ? row.parents[1] : row.parents[0];
        if (activeEarlierMatches(slotPlan, resolutions, "email").length === 0) {
          return false;
        }
        return choice?.action !== "reuse" && choice?.action !== "skip" && choice?.action !== "link";
      }
      if (conflict.includes("repeats a phone")) {
        const slotPlan = parentMatch[1] === "2" ? row.parents[1] : row.parents[0];
        if (activeEarlierMatches(slotPlan, resolutions, "phone").length === 0) {
          return false;
        }
        return (
          choice?.action !== "reuse" &&
          choice?.action !== "skip" &&
          choice?.action !== "link" &&
          !(choice?.action === "create" && choice.sharedContactConfirmed === true)
        );
      }
      if (conflict.includes("more than one existing parent email")) {
        return choice?.action !== "link" && choice?.action !== "skip";
      }
    }

    return true;
  });
}

function canonicalSlot(slot: ParentSlotResolution | undefined) {
  if (!slot) {
    return null;
  }

  return {
    action: slot.action ?? null,
    parentId: slot.parentId ?? null,
    fromRow: slot.fromRow ?? null,
    fromSlot: slot.fromSlot ?? null,
    firstName: slot.firstName ?? null,
    lastName: slot.lastName ?? null,
    nameConfirmed: slot.nameConfirmed === true,
    sharedContactConfirmed: slot.sharedContactConfirmed === true,
  };
}

export function canonicalParentImportKey(
  clubId: string,
  rows: ParentImportRowInput[],
  resolutions: ParentImportResolution[]
) {
  const normalized = [...resolutions]
    .map((item) => ({
      rowNumber: item.rowNumber,
      skipRow: item.skipRow === true,
      memberId: item.memberId ?? null,
      parent1: canonicalSlot(item.parent1),
      parent2: canonicalSlot(item.parent2),
    }))
    .sort((left, right) => left.rowNumber - right.rowNumber);

  return JSON.stringify({ clubId, rows, resolutions: normalized });
}
