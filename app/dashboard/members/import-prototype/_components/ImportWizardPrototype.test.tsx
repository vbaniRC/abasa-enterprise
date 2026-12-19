/**
 * Practice wizard gates. Local sample state only.
 * Run: npx --yes tsx --test app/dashboard/members/import-prototype/_components/ImportWizardPrototype.test.tsx
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import React, { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";

import { ImportWizardPrototype } from "@/app/dashboard/members/import-prototype/_components/ImportWizardPrototype";

globalThis.React = React;

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});

for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "Node",
  "Event",
  "File",
  "DataTransfer",
] as const) {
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

function buttonByName(name: string) {
  const button = Array.from(document.querySelectorAll("button")).find(
    (item) => item.textContent?.replace(/\s+/g, " ").trim() === name
  );

  assert.equal(button?.tagName, "BUTTON", `Missing button ${name}`);
  return button as HTMLButtonElement;
}

async function clickButton(name: string) {
  const button = buttonByName(name);
  await act(async () => {
    button.click();
  });
}

async function chooseFile(name: string) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  assert.equal(input?.tagName, "INPUT");
  const file = { name };
  Object.defineProperty(input, "files", {
    configurable: true,
    value: {
      0: file,
      length: 1,
      item: () => file,
    },
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function setSelect(id: string, value: string) {
  const select = document.getElementById(id) as HTMLSelectElement;
  assert.equal(select?.tagName, "SELECT");
  const setter = Object.getOwnPropertyDescriptor(
    dom.window.HTMLSelectElement.prototype,
    "value"
  )?.set;
  await act(async () => {
    setter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function tick(name: string) {
  const box = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(
    (item) => item.closest("label")?.textContent?.includes(name)
  );
  assert.equal(box?.tagName, "INPUT", name);
  const checkbox = box as HTMLInputElement;
  await act(async () => {
    checkbox.click();
  });
}

describe("import wizard prototype", () => {
  let root: Root | null = null;
  const closes: string[] = [];

  after(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
  });

  it("walks every step, keeps entries, and only advances when the step is complete", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        createElement(ImportWizardPrototype, {
          paceMs: 0,
          onClose: (reason: string) => {
            closes.push(reason);
          },
        })
      );
    });

    assert.equal(document.querySelector('[role="dialog"]')?.getAttribute("aria-modal"), "true");
    assert.equal(buttonByName("Back").disabled, true);
    assert.equal(buttonByName("Next").disabled, true);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "1"
    );

    await chooseFile("members.csv");
    assert.match(document.body.textContent ?? "", /ending in \.xlsx or \.xls/);
    assert.equal(buttonByName("Next").disabled, true);

    await chooseFile("club.xlsx");
    assert.match(document.body.textContent ?? "", /club\.xlsx/);
    assert.equal(buttonByName("Next").disabled, false);
    await clickButton("Next");
    assert.match(document.body.textContent ?? "", /All required columns look fine/);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "2"
    );

    await setSelect("map-lastName", "First name");
    assert.match(document.body.textContent ?? "", /more than once/);
    assert.equal(buttonByName("Next").disabled, true);
    await setSelect("map-lastName", "Last name");
    assert.equal(buttonByName("Next").disabled, false);

    await clickButton("Back");
    assert.match(document.body.textContent ?? "", /club\.xlsx/);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "1"
    );
    await clickButton("Next");

    await clickButton("Next");
    assert.match(document.body.textContent ?? "", /Total rows/);
    assert.equal(buttonByName("Next").disabled, true);
    await tick("I have reviewed this preview.");
    assert.equal(buttonByName("Next").disabled, false);
    await clickButton("Next");

    assert.match(document.body.textContent ?? "", /Luka Horvat/);
    assert.equal(buttonByName("Next").disabled, true);
    await act(async () => {
      document
        .querySelector<HTMLInputElement>('input[name="dup-luka"][value="import"]')
        ?.click();
      document
        .querySelector<HTMLInputElement>('input[name="dup-petra"][value="skip"]')
        ?.click();
    });
    assert.equal(buttonByName("Next").disabled, false);
    await clickButton("Next");

    assert.match(document.body.textContent ?? "", /Sample club directory/);
    assert.match(document.body.textContent ?? "", /Members ready to import/);
    assert.equal(buttonByName("Next").disabled, true);
    await tick("I have checked this summary");
    await clickButton("Next");

    assert.match(document.body.textContent ?? "", /Demonstration — nothing is saved/);
    assert.match(document.body.textContent ?? "", /Practice import finished/);
    assert.match(document.body.textContent ?? "", /Imported/);
    assert.equal(buttonByName("Back").disabled, true);
    assert.equal(buttonByName("Finish").textContent?.trim(), "Finish");
    await clickButton("Finish");
    assert.deepEqual(closes, ["finish"]);
    await act(async () => {
      root?.unmount();
    });
    root = null;
  });

  it("continues automatically when the sample has no duplicates", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        createElement(ImportWizardPrototype, {
          paceMs: 60000,
          onClose: () => undefined,
        })
      );
    });

    await chooseFile("clean-roster.xlsx");
    await clickButton("Next");
    await clickButton("Next");
    await tick("I have reviewed this preview.");
    await clickButton("Next");
    assert.match(
      document.body.textContent ?? "",
      /No duplicates found\. You're ready to continue\./
    );
    assert.equal(buttonByName("Next").disabled, false);
    await clickButton("Next");
    await tick("I have checked this summary");
    await clickButton("Next");
    assert.match(document.body.textContent ?? "", /Demonstration — nothing is saved/);
    assert.equal(buttonByName("Back").disabled, true);
    assert.equal(buttonByName("Cancel").disabled, true);
    assert.equal(buttonByName("Working…").disabled, true);
    assert.equal(
      document.querySelector('[aria-label="Wizard progress"]')?.getAttribute("aria-valuenow"),
      "6"
    );
    await act(async () => {
      root?.unmount();
    });
    root = null;
  });

  it("confirms before cancelling work that would be lost", async () => {
    const reasons: string[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        createElement(ImportWizardPrototype, {
          paceMs: 60000,
          onClose: (reason: string) => {
            reasons.push(reason);
          },
        })
      );
    });

    await chooseFile("club.xlsx");
    await clickButton("Cancel");
    assert.match(document.body.textContent ?? "", /Close the wizard\?/);
    await clickButton("Keep working");
    assert.equal(document.body.textContent?.includes("Close the wizard?"), false);
    assert.match(document.body.textContent ?? "", /club\.xlsx/);
    await clickButton("Cancel");
    await clickButton("Close wizard");
    assert.deepEqual(reasons, ["cancel"]);

    await act(async () => {
      root?.unmount();
    });
    root = null;
  });
});
