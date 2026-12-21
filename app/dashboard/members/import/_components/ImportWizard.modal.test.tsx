/**
 * Wizard 2.0 modal gates over the real parser.
 * Run: npx --yes tsx --test app/dashboard/members/import/_components/ImportWizard.modal.test.tsx
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import Module from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import React, { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";

const actionsStub = "/tmp/abasa-import-actions-stub.js";
writeFileSync(
  actionsStub,
  `async function loadImportExistingMembers() {
  return { ok: true, members: [] };
}
async function runMemberImportDryRun() {
  return {
    ok: false,
    persisted: false,
    message: "Dry-run is not invoked by the navigation test.",
  };
}
async function runMemberImportTestLive() {
  return {
    ok: false,
    persisted: false,
    code: "blocked",
    message: "BLOCKED: the database import write gate is disabled.",
  };
}
async function runMemberImportLive() {
  throw new Error("Production live import must not be called while writes are disabled.");
}
async function reconcileMemberImportRun() {
  return { ok: false, code: "not_found", runId: "", message: "This import run is not saved yet." };
}
module.exports = { loadImportExistingMembers, runMemberImportDryRun, runMemberImportTestLive, runMemberImportLive, reconcileMemberImportRun };
`
);

const moduleLoader = Module as unknown as {
  _resolveFilename: (
    request: string,
    parent: NodeModule | null,
    isMain: boolean,
    options?: object
  ) => string;
};
const originalResolve = moduleLoader._resolveFilename;
moduleLoader._resolveFilename = function resolve(request, parent, isMain, options) {
  if (request === "server-only") return "/tmp/server-only-stub.js";
  if (request.includes("import/_lib/import-actions")) return actionsStub;
  return originalResolve.call(this, request, parent, isMain, options);
};

let ImportResultStep: typeof import("@/app/dashboard/members/import/_components/ImportResultStep").ImportResultStep;
let ImportWizard: typeof import("@/app/dashboard/members/import/_components/ImportWizard").ImportWizard;
let interpretDryRunResponse: typeof import("@/app/dashboard/members/import/_components/ImportWizard").interpretDryRunResponse;
let ImportConfirmStep: typeof import("@/app/dashboard/members/import/_components/ImportConfirmStep").ImportConfirmStep;
let IMPORT_PRODUCTION_WRITES_ENABLED: boolean;

globalThis.React = React;

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});

for (const key of ["window", "document", "navigator", "HTMLElement", "Node", "Event", "File"] as const) {
  Object.defineProperty(globalThis, key, {
    value: dom.window[key],
    configurable: true,
    writable: true,
  });
}

Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  value: true,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, "self", {
  value: dom.window,
  configurable: true,
  writable: true,
});

function buttonByName(name: string) {
  const button = Array.from(document.querySelectorAll("button")).find(
    (item) => item.textContent?.replace(/\s+/g, " ").trim() === name
  );
  assert.equal(button?.tagName, "BUTTON", `Missing button ${name}`);
  return button as HTMLButtonElement;
}

describe("import wizard modal", () => {
  let root: Root | null = null;

  before(async () => {
    ({ ImportResultStep } = await import(
      "@/app/dashboard/members/import/_components/ImportResultStep"
    ));
    ({ ImportWizard, interpretDryRunResponse } = await import(
      "@/app/dashboard/members/import/_components/ImportWizard"
    ));
    ({ ImportConfirmStep } = await import(
      "@/app/dashboard/members/import/_components/ImportConfirmStep"
    ));
    ({ IMPORT_PRODUCTION_WRITES_ENABLED } = await import(
      "@/app/dashboard/members/import/_lib/types"
    ));
  });

  after(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
  });

  it("keeps writes off and does not call the live import action", () => {
    assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
    const source = readFileSync(
      "app/dashboard/members/import/_components/ImportWizard.tsx",
      "utf8"
    );
    const call = source.indexOf("await runMemberImportTestLive(");
    const gate = source.indexOf("if (!liveControlEnabled)");
    assert.ok(call > gate && gate !== -1);
    assert.match(source, /testLiveWritesEnabled = false/);
    assert.match(source, /managerImportEnabled = false/);
    assert.doesNotMatch(source, /testLiveWritesEnabled=\{true\}/);
    assert.match(source, /await runMemberImportLive\(/);
    assert.match(
      source,
      /LIVE Import is confirmed separately after this dry-run/
    );
    assert.doesNotMatch(source, /ABASA_PRODUCTION_LIVE_IMPORT_EXPIRES_AT/);
    assert.doesNotMatch(source, /ABASA_TEST_LIVE_IMPORT|EXPIRES_AT/);
    assert.match(source, /runMemberImportDryRun/);
    assert.doesNotMatch(
      source,
      /Pipeline: parse → map → validate → duplicates → manual resolution → parents → preflight → dry-run/
    );
    assert.doesNotMatch(source, /demo-data|import-prototype|SAMPLE_DIRECTORY/);
  });

  it("parses a real roster, blocks Next until a name column is mapped, and preserves the file on Back", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(ImportWizard));
    });

    assert.equal(document.querySelector('[role="dialog"]')?.getAttribute("aria-modal"), "true");
    assert.equal(buttonByName("Back").disabled, true);
    assert.equal(buttonByName("Next").disabled, true);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "1"
    );

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const csv = "Prezime,Ime,Sifra\nKovač,Ana,AK-1\n";
    const file = new File([csv], "roster.csv", { type: "text/csv" });
    if (typeof file.arrayBuffer !== "function") {
      Object.defineProperty(file, "arrayBuffer", {
        value: async () => new TextEncoder().encode(csv).buffer,
      });
    }
    Object.defineProperty(input, "files", {
      configurable: true,
      value: { 0: file, length: 1, item: () => file },
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    assert.match(document.body.textContent ?? "", /roster\.csv/);
    assert.equal(buttonByName("Next").disabled, false);
    await act(async () => {
      buttonByName("Next").click();
    });
    assert.match(document.body.textContent ?? "", /Map columns/);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "2"
    );

    const lastName = Array.from(document.querySelectorAll("label"))
      .find((label) => label.textContent?.includes("Last name"))
      ?.htmlFor;
    const firstName = Array.from(document.querySelectorAll("label"))
      .find((label) => label.textContent?.trim() === "First name")
      ?.htmlFor;
    assert.ok(lastName && firstName);
    const lastSelect = document.getElementById(lastName) as HTMLSelectElement;
    const firstSelect = document.getElementById(firstName) as HTMLSelectElement;
    const setValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLSelectElement.prototype,
      "value"
    )?.set;
    await act(async () => {
      setValue?.call(lastSelect, "");
      lastSelect.dispatchEvent(new Event("change", { bubbles: true }));
      setValue?.call(firstSelect, "");
      firstSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.match(document.body.textContent ?? "", /Map at least a name column/);
    assert.equal(buttonByName("Next").disabled, true);

    await act(async () => {
      setValue?.call(lastSelect, "Prezime");
      lastSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(buttonByName("Next").disabled, false);

    await act(async () => {
      buttonByName("Next").click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    assert.match(document.body.textContent ?? "", /Kovač/);
    assert.match(document.body.textContent ?? "", /Preview/);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "3"
    );

    await act(async () => {
      buttonByName("Back").click();
    });
    assert.match(document.body.textContent ?? "", /Map columns/);
    await act(async () => {
      buttonByName("Next").click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    assert.match(document.body.textContent ?? "", /Kovač/);

    await act(async () => {
      buttonByName("Back").click();
    });
    await act(async () => {
      buttonByName("Back").click();
    });
    assert.match(document.body.textContent ?? "", /roster\.csv/);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "1"
    );
  });

  it("shows mapped xlsx rows on the preview and flags invalid rows", async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    document.body.replaceChildren();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const xlsxRoot = createRoot(container);
    await act(async () => {
      xlsxRoot.render(createElement(ImportWizard));
    });
    const bytes = readFileSync(
      "app/dashboard/members/import/_lib/__fixtures__/wizard-roster.xlsx"
    );
    const file = new File([bytes], "wizard-roster.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", {
      configurable: true,
      value: { 0: file, length: 1, item: () => file },
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    assert.equal(buttonByName("Next").disabled, false);
    await act(async () => {
      buttonByName("Next").click();
    });
    assert.match(document.body.textContent ?? "", /Map columns/);
    assert.match(document.body.textContent ?? "", /Prezime/);
    assert.doesNotMatch(document.body.textContent ?? "", /Pipeline:/);

    const email = Array.from(document.querySelectorAll("label"))
      .find((label) => label.textContent?.trim() === "Email")
      ?.htmlFor;
    const phone = Array.from(document.querySelectorAll("label"))
      .find((label) => label.textContent?.trim() === "Phone")
      ?.htmlFor;
    assert.ok(email && phone);
    const emailSelect = document.getElementById(email) as HTMLSelectElement;
    const phoneSelect = document.getElementById(phone) as HTMLSelectElement;
    const setValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLSelectElement.prototype,
      "value"
    )?.set;
    await act(async () => {
      setValue?.call(phoneSelect, "E-mail");
      phoneSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.match(document.body.textContent ?? "", /matched more than once/);
    assert.equal(buttonByName("Next").disabled, true);
    await act(async () => {
      setValue?.call(phoneSelect, "");
      phoneSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(buttonByName("Next").disabled, false);
    void emailSelect;

    await act(async () => {
      buttonByName("Next").click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    const text = document.body.textContent ?? "";
    assert.match(text, /Kovač/);
    assert.match(text, /Ana/);
    assert.match(text, /AK-1/);
    assert.match(text, /Marko/);
    assert.match(text, /AK-2/);
    assert.match(text, /Last name is required to import as new/);
    assert.match(text, /Email address is not valid/);
    assert.equal(buttonByName("Next").disabled, false);

    await act(async () => {
      buttonByName("Back").click();
    });
    assert.match(document.body.textContent ?? "", /wizard-roster\.xlsx|Map columns/);
    await act(async () => {
      buttonByName("Next").click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    assert.match(document.body.textContent ?? "", /Kovač Ana|Kovač/);
    await act(async () => {
      xlsxRoot.unmount();
    });
  });

  it("replaces the preview with the latest Excel file and explains a blocked Next", async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    document.body.replaceChildren();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const fileRoot = createRoot(container);
    await act(async () => {
      fileRoot.render(createElement(ImportWizard));
    });

    async function choose(name: string) {
      const bytes = readFileSync(
        `app/dashboard/members/import/_lib/__fixtures__/${name}`
      );
      const file = new File([bytes], name, {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      Object.defineProperty(input, "files", {
        configurable: true,
        value: { 0: file, length: 1, item: () => file },
      });
      await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 400));
      });
    }

    async function openPreview() {
      assert.equal(buttonByName("Next").disabled, false);
      await act(async () => {
        buttonByName("Next").click();
      });
      await act(async () => {
        buttonByName("Next").click();
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    }

    await choose("wizard-file-a.xlsx");
    assert.match(document.body.textContent ?? "", /wizard-file-a\.xlsx/);
    await openPreview();
    let text = document.body.textContent ?? "";
    assert.match(text, /wizard-file-a\.xlsx/);
    assert.match(text, /Lončar/);
    assert.match(text, /Iva/);
    assert.doesNotMatch(text, /Grgić|Petar|Tina/);
    assert.equal(buttonByName("Next").disabled, false);
    await act(async () => {
      buttonByName("Next").click();
    });
    assert.match(document.body.textContent ?? "", /Manual resolution/);
    await act(async () => {
      buttonByName("Back").click();
    });
    assert.match(document.body.textContent ?? "", /Lončar/);

    await act(async () => {
      buttonByName("Back").click();
    });
    await act(async () => {
      buttonByName("Back").click();
    });
    await choose("wizard-file-b.xlsx");
    await openPreview();
    text = document.body.textContent ?? "";
    assert.match(text, /wizard-file-b\.xlsx/);
    assert.match(text, /Grgić/);
    assert.match(text, /Petar/);
    assert.match(text, /Tina/);
    assert.match(text, /Last name is required to import as new/);
    assert.match(text, /Email address is not valid/);
    assert.doesNotMatch(text, /Lončar|Iva/);
    assert.equal(buttonByName("Next").disabled, false);

    await act(async () => {
      buttonByName("Back").click();
    });
    await act(async () => {
      buttonByName("Back").click();
    });
    await choose("wizard-file-c.xlsx");
    await openPreview();
    text = document.body.textContent ?? "";
    assert.match(text, /wizard-file-c\.xlsx/);
    assert.match(text, /Tina/);
    assert.match(text, /Next stays off because no row can be imported/);
    assert.match(text, /Last name is required to import as new/);
    assert.doesNotMatch(text, /Lončar|Grgić|Petar|Iva/);
    assert.equal(buttonByName("Next").disabled, true);

    await act(async () => {
      fileRoot.unmount();
    });
  });

  it("keeps an older parse from replacing a newer Excel file", async () => {
    document.body.replaceChildren();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const raceRoot = createRoot(container);
    await act(async () => {
      raceRoot.render(createElement(ImportWizard));
    });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const files = ["wizard-file-a.xlsx", "wizard-file-b.xlsx"].map((name) => {
      const bytes = readFileSync(
        `app/dashboard/members/import/_lib/__fixtures__/${name}`
      );
      return new File([bytes], name, {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    });
    await act(async () => {
      for (const file of files) {
        Object.defineProperty(input, "files", {
          configurable: true,
          value: { 0: file, length: 1, item: () => file },
        });
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    assert.match(document.body.textContent ?? "", /wizard-file-b\.xlsx/);
    assert.doesNotMatch(document.body.textContent ?? "", /wizard-file-a\.xlsx/);
    assert.equal(buttonByName("Next").disabled, false);
    await act(async () => {
      buttonByName("Next").click();
    });
    await act(async () => {
      buttonByName("Next").click();
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const text = document.body.textContent ?? "";
    assert.match(text, /Grgić/);
    assert.match(text, /Petar/);
    assert.doesNotMatch(text, /Lončar/);
    await act(async () => {
      raceRoot.unmount();
    });
  });

  it("classifies dry-run responses and shows the target club before any live call", async () => {
    assert.equal(
      interpretDryRunResponse({ ok: true, result: { persisted: false } }),
      "simulated"
    );
    assert.equal(
      interpretDryRunResponse({ ok: true, result: { persisted: true } }),
      "refused"
    );
    assert.equal(
      interpretDryRunResponse({ ok: false, message: "no" }),
      "failed"
    );
    assert.equal(interpretDryRunResponse({ ok: true }), "unknown");
    assert.equal(interpretDryRunResponse(null), "unknown");

    document.body.replaceChildren();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const confirmRoot = createRoot(container);
    const counts = {
      includedNewCandidates: 2,
      includedResolvedDuplicateKeepers: 0,
      excludedDuplicateRows: 1,
      excludedNonMemberRows: 0,
      needsManualReview: 1,
      invalid: 1,
      finalMemberCandidateCount: 2,
      excludedConfirmedMatches: 1,
      excludedUnresolvedMatches: 0,
    };
    await act(async () => {
      confirmRoot.render(
        createElement(ImportConfirmStep, {
          selectedCount: 2,
          wouldCreateMembers: 2,
          counts,
          summary: {
            totalRows: 4,
            validRows: 2,
            invalidRows: 1,
            warningRows: 1,
            possibleDuplicates: 1,
            skippedRows: 2,
            readyToImport: 2,
            schemaUnsupportedFieldCount: 0,
            newCandidates: 2,
            exactMatches: 1,
            needsReviewRows: 1,
            parentReviewRows: 0,
            wouldCreateMembers: 2,
          },
          clubName: "Fictional Athletic Club",
          onConfirm: () => undefined,
          onBack: () => undefined,
          hideActions: true,
        })
      );
    });
    const text = document.body.textContent ?? "";
    assert.match(text, /Target club: Fictional Athletic Club/);
    assert.match(text, /Members to import: 2/);
    assert.match(text, /Members skipped: 1/);
    assert.match(text, /Members requiring attention: 2/);
    assert.match(text, /Live import \(unavailable\)/);
    assert.match(text, /does not call the import RPC/);
    assert.match(text, /confirmation field stays hidden/);
    assert.equal(
      document.querySelector('[aria-label="Type CONFIRM TEST LIVE IMPORT"]'),
      null
    );
    assert.equal(
      Array.from(document.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("Live import")
      )?.hasAttribute("disabled"),
      true
    );
    await act(async () => {
      confirmRoot.unmount();
    });
  });

  it("keeps live import disabled until acknowledgement and renders each outcome", async () => {
    document.body.replaceChildren();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const view = createRoot(container);
    let clicks = 0;
    const counts = {
      includedNewCandidates: 1,
      includedResolvedDuplicateKeepers: 0,
      excludedDuplicateRows: 0,
      excludedNonMemberRows: 0,
      needsManualReview: 0,
      invalid: 0,
      finalMemberCandidateCount: 1,
      excludedConfirmedMatches: 0,
      excludedUnresolvedMatches: 0,
    };
    const summary = {
      totalRows: 1,
      validRows: 1,
      invalidRows: 0,
      warningRows: 0,
      possibleDuplicates: 0,
      skippedRows: 0,
      readyToImport: 1,
      schemaUnsupportedFieldCount: 0,
      newCandidates: 1,
      exactMatches: 0,
      needsReviewRows: 0,
      parentReviewRows: 0,
      wouldCreateMembers: 1,
    };
    await act(async () => {
      view.render(
        createElement(ImportConfirmStep, {
          selectedCount: 1,
          wouldCreateMembers: 1,
          counts,
          summary,
          testLiveWritesEnabled: true,
          testLiveConfirmation: "",
          onTestLiveImport: () => {
            clicks += 1;
          },
          onConfirm: () => undefined,
          onBack: () => undefined,
          hideActions: true,
        })
      );
    });
    const liveButton = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("TEST-ONLY LIVE IMPORT")
    );
    assert.equal(liveButton?.hasAttribute("disabled"), true);
    assert.ok(document.querySelector('[aria-label="Type CONFIRM TEST LIVE IMPORT"]'));
    assert.match(
      document.body.textContent ?? "",
      /button stays off until you type CONFIRM TEST LIVE IMPORT exactly/
    );
    await act(async () => {
      view.render(
        createElement(ImportConfirmStep, {
          selectedCount: 1,
          wouldCreateMembers: 1,
          counts,
          summary,
          testLiveWritesEnabled: true,
          testLiveConfirmation: "confirm test live import",
          onTestLiveImport: () => {
            clicks += 1;
          },
          onConfirm: () => undefined,
          onBack: () => undefined,
          hideActions: true,
        })
      );
    });
    const wrongPhrase = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("TEST-ONLY LIVE IMPORT")
    );
    assert.equal(wrongPhrase?.hasAttribute("disabled"), true);
    await act(async () => {
      view.render(
        createElement(ImportConfirmStep, {
          selectedCount: 1,
          wouldCreateMembers: 1,
          counts,
          summary,
          testLiveWritesEnabled: true,
          testLiveConfirmation: "CONFIRM TEST LIVE IMPORT",
          busy: false,
          onTestLiveImport: () => {
            clicks += 1;
          },
          onConfirm: () => undefined,
          onBack: () => undefined,
          hideActions: true,
        })
      );
    });
    const enabled = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("TEST-ONLY LIVE IMPORT")
    );
    (enabled as HTMLButtonElement).click();
    assert.equal(clicks, 1);
    assert.match(document.body.textContent ?? "", /Confirming runs the dry-run only/);
    assert.doesNotMatch(
      document.body.textContent ?? "",
      /sends those rows through the existing live import action/
    );
    await act(async () => {
      view.render(
        createElement(ImportConfirmStep, {
          selectedCount: 1,
          wouldCreateMembers: 1,
          counts,
          summary,
          testLiveWritesEnabled: true,
          testLiveConfirmation: "CONFIRM TEST LIVE IMPORT",
          actionsLocked: true,
          onTestLiveImport: () => {
            clicks += 1;
          },
          onConfirm: () => undefined,
          onBack: () => undefined,
          hideActions: true,
        })
      );
    });
    const locked = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("TEST-ONLY LIVE IMPORT")
    );
    assert.equal(locked?.hasAttribute("disabled"), true);
    (locked as HTMLButtonElement).click();
    assert.equal(clicks, 1);
    await act(async () => {
      view.render(
        createElement(ImportResultStep, {
          result: null,
          liveOutcome: {
            kind: "persisted",
            message: "The server confirmed this import was saved.",
            runId: "550e8400-e29b-41d4-a716-446655440000",
          },
          onStartOver: () => undefined,
          hideActions: true,
        })
      );
    });
    assert.match(document.body.textContent ?? "", /Successfully imported/);
    assert.match(document.body.textContent ?? "", /The server confirmed this import was saved/);
    await act(async () => {
      view.render(
        createElement(ImportResultStep, {
          result: null,
          liveOutcome: {
            kind: "unknown",
            message: "The import outcome is unknown.",
            runId: "550e8400-e29b-41d4-a716-446655440000",
          },
          onStartOver: () => undefined,
          hideActions: true,
        })
      );
    });
    const unknownText = document.body.textContent ?? "";
    assert.match(unknownText, /Unknown outcome/);
    assert.doesNotMatch(unknownText, /Successfully imported/);
    await act(async () => {
      view.unmount();
    });
  });

  it("renders a dry-run result as simulated and not saved", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const resultRoot = createRoot(container);
    await act(async () => {
      resultRoot.render(
        createElement(ImportResultStep, {
          hideActions: true,
          onStartOver: () => undefined,
          result: {
            mode: "dry_run",
            imported: 2,
            skipped: 1,
            failed: 0,
            needsReview: 1,
            persisted: false,
            message: "Dry-run complete.",
            rowResults: [
              { rowNumber: 2, status: "dry_run", detail: "Would create Ana Kovač" },
            ],
          },
        })
      );
    });
    assert.match(document.body.textContent ?? "", /persisted=false/);
    assert.match(document.body.textContent ?? "", /Would import \(simulated\)/);
    assert.match(document.body.textContent ?? "", /DRY-RUN \/ Simulated/);
    assert.doesNotMatch(document.body.textContent ?? "", /Live import/);
    assert.doesNotMatch(document.body.textContent ?? "", /Return to confirmation/);
    await act(async () => {
      resultRoot.unmount();
    });
  });

  it("requires the reviewed plan phrase before LIVE Import", async () => {
    document.body.replaceChildren();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const resultRoot = createRoot(container);
    let clicks = 0;
    const result = {
      mode: "dry_run" as const,
      imported: 1,
      skipped: 0,
      failed: 0,
      needsReview: 0,
      persisted: false,
      message: "Dry-run complete.",
      rowResults: [
        { rowNumber: 2, status: "dry_run" as const, detail: "Would create a member" },
      ],
    };
    await act(async () => {
      resultRoot.render(
        createElement(ImportResultStep, {
          hideActions: true,
          onStartOver: () => undefined,
          managerImportEnabled: true,
          managerPlanReady: true,
          managerConfirmation: "",
          onManagerLiveImport: () => {
            clicks += 1;
          },
          result,
        })
      );
    });
    const button = Array.from(document.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("LIVE Import")
    );
    assert.equal(button?.hasAttribute("disabled"), true);
    assert.doesNotMatch(document.body.textContent ?? "", /Successfully imported/);
    button?.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    assert.equal(clicks, 0);
    await act(async () => {
      resultRoot.render(
        createElement(ImportResultStep, {
          hideActions: true,
          onStartOver: () => undefined,
          managerImportEnabled: true,
          managerPlanReady: true,
          managerConfirmation: "CONFIRM LIVE IMPORT",
          onManagerLiveImport: () => {
            clicks += 1;
          },
          result,
        })
      );
    });
    const ready = Array.from(document.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("LIVE Import")
    );
    assert.equal(ready?.hasAttribute("disabled"), false);
    ready?.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    assert.equal(clicks, 1);
    await act(async () => {
      resultRoot.render(
        createElement(ImportResultStep, {
          hideActions: true,
          onStartOver: () => undefined,
          managerImportEnabled: true,
          managerPlanReady: true,
          managerLiveAvailable: false,
          managerConfirmation: "CONFIRM LIVE IMPORT",
          onManagerLiveImport: () => {
            clicks += 1;
          },
          result,
        })
      );
    });
    const stopped = Array.from(document.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("LIVE Import")
    );
    assert.equal(stopped?.hasAttribute("disabled"), true);
    await act(async () => {
      resultRoot.unmount();
    });
  });

  it("returns from a simulated dry-run to confirmation without a live call", async () => {
    const source = readFileSync(
      "app/dashboard/members/import/_components/ImportWizard.tsx",
      "utf8"
    );
    assert.match(
      source,
      /onReturnToConfirmation=\{\(\) => setStep\("confirm"\)\}/
    );
    assert.match(source, /step === "result" \? "Finish"/);
    const startOver = source.slice(
      source.indexOf("function handleStartOver"),
      source.indexOf("function leaveWizard")
    );
    assert.match(startOver, /setRows\(\[\]\)/);
    assert.match(startOver, /setMapping\(\{\}\)/);
    assert.match(startOver, /setDecisions\(emptyManualResolutionDecisions\(\)\)/);
    assert.match(startOver, /liveRunIdRef\.current = null/);
    assert.match(source, /function leaveWizard\(\) \{\s*handleStartOver\(\)/);
    assert.match(source, /livePayloadRef\.current === payload \? liveRunIdRef\.current : null/);
    assert.match(source, /if \(busy \|\| confirmLockRef\.current\) return;/);
    assert.match(
      readFileSync(
        "app/dashboard/members/import/_components/ImportWizardFrame.tsx",
        "utf8"
      ),
      /disabled=\{busy\}/
    );
    assert.match(
      readFileSync(
        "app/dashboard/members/import/_components/ImportConfirmStep.tsx",
        "utf8"
      ),
      /Confirming runs the dry-run only/
    );
    const returnHandler = source.slice(
      source.indexOf("onReturnToConfirmation"),
      source.indexOf("onReturnToConfirmation") + 80
    );
    assert.doesNotMatch(returnHandler, /runMemberImport|setRows|setDecisions|setMapping|liveRunIdRef/);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const view = createRoot(container);
    let returns = 0;
    const simulated = {
      mode: "dry_run" as const,
      imported: 2,
      skipped: 0,
      failed: 0,
      needsReview: 0,
      persisted: false,
      message: "Dry-run complete.",
      rowResults: [
        { rowNumber: 2, status: "dry_run" as const, detail: "Would create Lara" },
      ],
    };
    await act(async () => {
      view.render(
        createElement(ImportResultStep, {
          hideActions: true,
          onStartOver: () => undefined,
          onReturnToConfirmation: () => {
            returns += 1;
          },
          result: simulated,
        })
      );
    });
    const text = document.body.textContent ?? "";
    assert.match(text, /Simulated dry-run result/);
    assert.match(text, /persisted=false/);
    assert.match(text, /Return to confirmation/);
    assert.doesNotMatch(text, /TEST-ONLY LIVE IMPORT/);
    const button = Array.from(document.querySelectorAll("button")).find((item) =>
      item.textContent?.includes("Return to confirmation")
    ) as HTMLButtonElement;
    button.click();
    assert.equal(returns, 1);
    await act(async () => {
      view.render(
        createElement(ImportResultStep, {
          hideActions: true,
          onStartOver: () => undefined,
          onReturnToConfirmation: () => {
            returns += 1;
          },
          result: { ...simulated, persisted: true },
        })
      );
    });
    assert.doesNotMatch(document.body.textContent ?? "", /Return to confirmation/);
    assert.match(document.body.textContent ?? "", /Unexpected persisted=true/);
    await act(async () => {
      view.unmount();
    });
  });
});
