import {
  MEMBER_FIELDS,
  type ColumnMapping,
  type DemoDuplicate,
  type DemoRow,
  type DuplicateDecision,
  type FieldKey,
} from "@/app/dashboard/members/import-prototype/_lib/demo-data";

export const WIZARD_STEPS = [
  { id: 1, label: "Upload", subtitle: "Choose the Excel file from your computer." },
  { id: 2, label: "Columns", subtitle: "Match each column to a member detail." },
  { id: 3, label: "Preview", subtitle: "Look through the sample rows before continuing." },
  {
    id: 4,
    label: "Duplicates",
    subtitle: "Decide what to do when someone may already be a member.",
  },
  { id: 5, label: "Confirm", subtitle: "Check the summary, then confirm the practice run." },
  { id: 6, label: "Result", subtitle: "This is a demonstration. Nothing is saved." },
] as const;

export type WizardStep = (typeof WIZARD_STEPS)[number]["id"];

export type ImportPhase = "idle" | "running" | "done";

export function excelExtension(fileName: string): "xlsx" | "xls" | null {
  const lower = fileName.trim().toLowerCase();

  if (lower.endsWith(".xlsx")) {
    return "xlsx";
  }

  if (lower.endsWith(".xls")) {
    return "xls";
  }

  return null;
}

export function isExcelFileName(fileName: string) {
  return excelExtension(fileName) !== null;
}

export function mappingIssues(mapping: ColumnMapping): string[] {
  const issues: string[] = [];

  for (const field of MEMBER_FIELDS) {
    if (field.required && !mapping[field.key]) {
      issues.push(`Choose a column for ${field.label}.`);
    }
  }

  const used = new Map<string, string[]>();

  for (const field of MEMBER_FIELDS) {
    const column = mapping[field.key];

    if (!column) {
      continue;
    }

    const labels = used.get(column) ?? [];
    labels.push(field.label);
    used.set(column, labels);
  }

  for (const column of Array.from(used.keys())) {
    const labels = used.get(column) ?? [];

    if (labels.length > 1) {
      issues.push(`${column} is matched more than once.`);
    }
  }

  return issues;
}

export function fieldsInConflict(mapping: ColumnMapping): Set<FieldKey> {
  const counts = new Map<string, number>();

  for (const field of MEMBER_FIELDS) {
    const column = mapping[field.key];

    if (!column) {
      continue;
    }

    counts.set(column, (counts.get(column) ?? 0) + 1);
  }

  const conflicted = new Set<FieldKey>();

  for (const field of MEMBER_FIELDS) {
    const column = mapping[field.key];

    if (column && (counts.get(column) ?? 0) > 1) {
      conflicted.add(field.key);
    }
  }

  return conflicted;
}

export function duplicatesResolved(
  duplicates: DemoDuplicate[],
  decisions: Partial<Record<string, DuplicateDecision>>
) {
  return duplicates.every((item) => {
    const decision = decisions[item.id];
    return decision === "import" || decision === "skip" || decision === "review";
  });
}

export type ImportSummary = {
  ready: number;
  skipped: number;
  attention: number;
  total: number;
};

export function summariseImport(
  rows: DemoRow[],
  duplicates: DemoDuplicate[],
  decisions: Partial<Record<string, DuplicateDecision>>
): ImportSummary {
  const duplicateByRow = new Map(duplicates.map((item) => [item.rowId, item]));
  let ready = 0;
  let skipped = 0;
  let attention = 0;

  for (const row of rows) {
    const duplicate = duplicateByRow.get(row.id);

    if (!duplicate) {
      if (row.tone === "attention") {
        attention += 1;
      } else {
        ready += 1;
      }
      continue;
    }

    const decision = decisions[duplicate.id];

    if (decision === "import") {
      ready += 1;
    } else if (decision === "skip") {
      skipped += 1;
    } else if (decision === "review") {
      attention += 1;
    }
  }

  return {
    ready,
    skipped,
    attention,
    total: rows.length,
  };
}

export type AdvanceInput = {
  step: WizardStep;
  fileValid: boolean;
  mapping: ColumnMapping;
  previewConfirmed: boolean;
  duplicates: DemoDuplicate[];
  decisions: Partial<Record<string, DuplicateDecision>>;
  summaryConfirmed: boolean;
  phase: ImportPhase;
};

export function canAdvance(input: AdvanceInput) {
  switch (input.step) {
    case 1:
      return input.fileValid;
    case 2:
      return mappingIssues(input.mapping).length === 0;
    case 3:
      return input.previewConfirmed;
    case 4:
      return duplicatesResolved(input.duplicates, input.decisions);
    case 5:
      return input.summaryConfirmed;
    case 6:
      return input.phase === "done";
    default:
      return false;
  }
}

export function wizardProgressValue(step: WizardStep) {
  return step;
}

export function wizardProgressPercent(step: WizardStep) {
  return Math.round((step / WIZARD_STEPS.length) * 100);
}

export function shouldConfirmCancel(input: {
  step: WizardStep;
  fileName: string | null;
  phase: ImportPhase;
}) {
  if (input.phase === "running" || input.phase === "done") {
    return false;
  }

  return input.step > 1 || Boolean(input.fileName);
}

export function demonstrationStatus(progress: number, done: boolean) {
  if (done || progress >= 1) {
    return "Demonstration complete";
  }

  if (progress < 0.34) {
    return "Reading the sample roster";
  }

  if (progress < 0.7) {
    return "Checking the sample rows";
  }

  return "Finishing the demonstration";
}

export function previewCounts(rows: DemoRow[]) {
  const attention = rows.filter((row) => row.tone === "attention").length;

  return {
    total: rows.length,
    ready: rows.length - attention,
    attention,
  };
}
