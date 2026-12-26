import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import React, { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});

for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "Node",
  "Event",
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
Object.defineProperty(dom.window.HTMLElement.prototype, "attachEvent", {
  value: () => undefined,
  configurable: true,
});
Object.defineProperty(dom.window.HTMLElement.prototype, "detachEvent", {
  value: () => undefined,
  configurable: true,
});
Object.defineProperty(globalThis, "self", {
  value: dom.window,
  configurable: true,
  writable: true,
});
globalThis.React = React;

function setNativeValue(
  element: HTMLInputElement | HTMLSelectElement,
  value: string
) {
  const prototype =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  const tracker = (
    element as HTMLInputElement & { _valueTracker?: { setValue: (value: string) => void } }
  )._valueTracker;
  tracker?.setValue("");
  setter?.call(element, value);
  element.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  element.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  const propsKey = Object.keys(element).find((key) => key.startsWith("__reactProps"));
  const props = propsKey
    ? ((element as unknown as Record<string, { onChange?: (event: { target: typeof element; currentTarget: typeof element }) => void }>)[propsKey])
    : null;
  props?.onChange?.({ target: element, currentTarget: element });
}

describe("VAT calculator UI", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  async function renderCalculator(locale = "en", currency = "EUR") {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
    container?.remove();
    const { VatCalculator } = await import(
      "@/app/dashboard/payments/_components/VatCalculator"
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(VatCalculator, { currency, locale }));
    });
  }

  async function rerenderCalculator(locale = "en", currency = "EUR") {
    const { VatCalculator } = await import(
      "@/app/dashboard/payments/_components/VatCalculator"
    );
    await act(async () => {
      root?.render(createElement(VatCalculator, { currency, locale }));
    });
  }

  after(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
    }
    container?.remove();
  });

  it("updates exclusive, inclusive, and comparison results immediately", async () => {
    await renderCalculator("en");
    assert.match(document.body.textContent ?? "", /SIMULATION ONLY/);
    assert.match(document.body.textContent ?? "", /€100\.00/);
    assert.match(document.body.textContent ?? "", /€25\.00/);
    assert.match(document.body.textContent ?? "", /€125\.00/);
    assert.equal(document.querySelector('button[type="submit"]'), null);
    assert.equal(
      Array.from(document.querySelectorAll("button")).some((button) =>
        /save|confirm/i.test(button.textContent ?? "")
      ),
      false
    );

    const includesVat = document.querySelector(
      'input[type="checkbox"]'
    ) as HTMLInputElement;
    await act(async () => {
      includesVat.click();
    });
    assert.match(document.body.textContent ?? "", /€80\.00/);
    assert.match(document.body.textContent ?? "", /€20\.00/);
    assert.match(document.body.textContent ?? "", /€100\.00/);

    const treatment = document.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      setNativeValue(treatment, "VAT_EXEMPT");
    });
    assert.match(document.body.textContent ?? "", /€0\.00/);
    assert.match(
      document.body.textContent ?? "",
      /exclusive and inclusive pricing produce the same amounts/
    );
  });

  it("resets only simulation inputs and supports keyboard focus", async () => {
    await renderCalculator("en");
    const fee = document.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setNativeValue(fee, "50.00");
    });
    assert.match(document.body.textContent ?? "", /€50\.00/);
    fee.focus();
    assert.equal(document.activeElement, fee);

    const reset = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Reset example"
    ) as HTMLButtonElement;
    reset.focus();
    assert.equal(document.activeElement, reset);
    await act(async () => {
      reset.click();
    });
    assert.equal((document.querySelector("input") as HTMLInputElement).value, "100.00");
    assert.match(document.body.textContent ?? "", /€125\.00/);
  });

  it("shows Croatian labels and validation messages", async () => {
    await renderCalculator("hr");
    assert.match(document.body.textContent ?? "", /SAMO SIMULACIJA/);
    assert.match(document.body.textContent ?? "", /Kalkulator \/ pregled PDV-a|Članarina/);
    assert.match(document.body.textContent ?? "", /25,00%/);
    const fee = document.querySelector("input") as HTMLInputElement;
    await act(async () => {
      setNativeValue(fee, "-10");
    });
    assert.match(document.body.textContent ?? "", /Članarina ne može biti negativna/);
    assert.equal(fee.getAttribute("aria-invalid"), "true");
  });

  it("opens and resets a zero-decimal currency with a valid example fee", async () => {
    await renderCalculator("en", "JPY");
    const fee = document.querySelector("input") as HTMLInputElement;
    assert.equal(fee.value, "100");
    assert.doesNotMatch(document.body.textContent ?? "", /Enter a valid membership fee/);
    assert.match(document.body.textContent ?? "", /¥125/);

    await act(async () => {
      setNativeValue(fee, "50");
    });
    const reset = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Reset example"
    ) as HTMLButtonElement;
    await act(async () => {
      reset.click();
    });
    assert.equal((document.querySelector("input") as HTMLInputElement).value, "100");
  });

  it("resets the example fee when the club currency scale changes", async () => {
    await renderCalculator("en", "EUR");
    assert.equal((document.querySelector("input") as HTMLInputElement).value, "100.00");
    await rerenderCalculator("en", "JPY");
    assert.equal((document.querySelector("input") as HTMLInputElement).value, "100");
    assert.doesNotMatch(document.body.textContent ?? "", /Enter a valid membership fee/);
    assert.match(document.body.textContent ?? "", /¥125/);
  });
});
