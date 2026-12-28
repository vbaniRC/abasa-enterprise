/**
 * Members directory pending-state component tests.
 * Run: npx --yes tsx --test app/dashboard/members/_components/members-directory-navigation.test.tsx
 */
import assert from "node:assert/strict";
import Module from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import React, { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";

globalThis.React = React;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pushes: string[] = [];
let currentPath = "/dashboard/members";
let currentSearch = "";
let deferUrlUpdate = false;

const navigationStub = {
  useRouter() {
    return {
      push(href: string) {
        pushes.push(href);
        if (deferUrlUpdate) {
          return;
        }
        const url = new URL(href, "http://members.local");
        currentPath = url.pathname;
        currentSearch = url.search;
        window.history.replaceState({}, "", `${currentPath}${currentSearch}`);
      },
      replace() {},
      prefetch() {},
      back() {},
    };
  },
  usePathname() {
    return currentPath;
  },
  useSearchParams() {
    return new URLSearchParams(currentSearch);
  },
};

const moduleLoader = Module as unknown as {
  _load: (request: string, parent: NodeModule, isMain: boolean) => unknown;
};
const originalLoad = moduleLoader._load;
moduleLoader._load = function (
  request: string,
  parent: NodeModule,
  isMain: boolean
) {
  if (request === "next/navigation") {
    return navigationStub;
  }
  return originalLoad.call(this, request, parent, isMain);
};

function installDom() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "http://members.local/dashboard/members",
  });
  const { window } = dom;
  Object.defineProperty(globalThis, "window", { value: window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: window.document, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
  Object.defineProperty(globalThis, "HTMLElement", { value: window.HTMLElement, configurable: true });
  Object.defineProperty(globalThis, "Node", { value: window.Node, configurable: true });
  Object.defineProperty(globalThis, "MutationObserver", {
    value: window.MutationObserver,
    configurable: true,
  });
  return dom;
}

describe("Members directory pending navigation", () => {
  let root: Root | null = null;
  let container: HTMLDivElement;
  let Navigation: typeof import("./members-directory-navigation");
  let SearchBar: typeof import("./SearchBar").SearchBar;
  let ClearMembersFilters: typeof import("./ClearMembersFilters").ClearMembersFilters;
  let StatusFilter: typeof import("./StatusFilter").StatusFilter;

  before(async () => {
    installDom();
    Navigation = await import("./members-directory-navigation");
    ({ SearchBar } = await import("./SearchBar"));
    ({ ClearMembersFilters } = await import("./ClearMembersFilters"));
    ({ StatusFilter } = await import("./StatusFilter"));
  });

  after(() => {
    moduleLoader._load = originalLoad;
  });

  function renderDirectory(queryKey: string) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    function Harness() {
      const [key, setKey] = useState(queryKey);
      return (
        <Navigation.MembersDirectoryNavigation queryKey={key}>
          <SearchBar defaultValue="" />
          <StatusFilter value="all" />
          <ClearMembersFilters />
          <Navigation.MembersDirectoryResults>
            <p data-result-row="true">Ana Horvat</p>
            <button type="button" onClick={() => setKey("ana|all|||1|")}>
              Finish navigation
            </button>
          </Navigation.MembersDirectoryResults>
        </Navigation.MembersDirectoryNavigation>
      );
    }

    act(() => {
      root?.render(<Harness />);
    });
  }

  it("shows pending immediately, keeps the previous row, and clears when the query key changes", async () => {
    pushes.length = 0;
    currentPath = "/dashboard/members";
    currentSearch = "";
    window.history.replaceState({}, "", "/dashboard/members");
    renderDirectory("|all|||1|");

    const input = container.querySelector('input[aria-label="Search members"]') as HTMLInputElement;
    const reactPropsKey = Object.keys(input).find((key) => key.startsWith("__reactProps"));
    const reactProps = reactPropsKey
      ? (input as unknown as Record<string, { onChange?: (event: { target: HTMLInputElement }) => void }>)[
          reactPropsKey
        ]
      : undefined;
    await act(async () => {
      input.value = "ana";
      reactProps?.onChange?.({ target: input });
    });

    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("data-members-results-pending"),
      "false"
    );

    const started = Date.now();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });

    const pendingMs = Date.now() - started;
    const results = container.querySelector("[data-members-results='true']");
    assert.equal(results?.getAttribute("data-members-results-pending"), "true");
    assert.equal(results?.getAttribute("aria-busy"), "true");
    assert.match(container.textContent ?? "", /Updating member results/);
    assert.match(container.textContent ?? "", /Ana Horvat/);
    assert.match(container.textContent ?? "", /previous search/);
    assert.equal(pushes.at(-1), "/dashboard/members?search=ana&page=1");
    assert.ok(pendingMs < 800, `pending activation took ${pendingMs} ms including debounce`);

    const finish = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Finish navigation"
    );
    await act(async () => {
      finish?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("data-members-results-pending"),
      "false"
    );
    assert.doesNotMatch(
      container.querySelector("[role='status']")?.textContent ?? "",
      /Updating member results/
    );

    root?.unmount();
    container.remove();
  });

  it("clears search through the shared navigation path", async () => {
    pushes.length = 0;
    currentPath = "/dashboard/members";
    currentSearch = "?search=ana";
    window.history.replaceState({}, "", "/dashboard/members?search=ana");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <Navigation.MembersDirectoryNavigation queryKey="ana|all|||1|">
          <SearchBar defaultValue="ana" />
          <Navigation.MembersDirectoryResults>
            <p>Ana Horvat</p>
          </Navigation.MembersDirectoryResults>
        </Navigation.MembersDirectoryNavigation>
      );
    });

    const clear = container.querySelector('button[aria-label="Clear search"]');
    await act(async () => {
      clear?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(pushes.at(-1), "/dashboard/members?page=1");
    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "true"
    );
    assert.match(container.textContent ?? "", /Ana Horvat/);

    root?.unmount();
    container.remove();
  });

  it("does not navigate again when the requested href is already current", async () => {
    pushes.length = 0;
    currentPath = "/dashboard/members";
    currentSearch = "?status=active&page=1";
    window.history.replaceState({}, "", "/dashboard/members?status=active&page=1");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <Navigation.MembersDirectoryNavigation queryKey="|active|||1|">
          <StatusFilter value="active" />
          <Navigation.MembersDirectoryResults>
            <p>Row</p>
          </Navigation.MembersDirectoryResults>
        </Navigation.MembersDirectoryNavigation>
      );
    });

    const active = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Active"
    );
    await act(async () => {
      active?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(pushes.length, 0);
    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "false"
    );

    root?.unmount();
    container.remove();
  });

  function setSearchValue(nextValue: string) {
    const input = container.querySelector(
      'input[aria-label="Search members"]'
    ) as HTMLInputElement;
    const reactPropsKey = Object.keys(input).find((key) =>
      key.startsWith("__reactProps")
    );
    const reactProps = reactPropsKey
      ? (input as unknown as Record<
          string,
          { onChange?: (event: { target: HTMLInputElement }) => void }
        >)[reactPropsKey]
      : undefined;
    input.value = nextValue;
    reactProps?.onChange?.({ target: input });
  }

  it("keeps the 300 ms debounce after a Search submit", async () => {
    pushes.length = 0;
    deferUrlUpdate = false;
    currentPath = "/dashboard/members";
    currentSearch = "";
    window.history.replaceState({}, "", "/dashboard/members");
    renderDirectory("|all|||1|");

    await act(async () => {
      setSearchValue("ana");
    });

    const form = container.querySelector("form");
    await act(async () => {
      form?.dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true })
      );
    });

    assert.equal(pushes.at(-1), "/dashboard/members?search=ana&page=1");

    await act(async () => {
      setSearchValue("marko");
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });

    assert.equal(pushes.at(-1), "/dashboard/members?search=marko&page=1");

    root?.unmount();
    container.remove();
  });

  it("lets Clear filters supersede a pending navigation before the URL updates", async () => {
    pushes.length = 0;
    deferUrlUpdate = true;
    currentPath = "/dashboard/members";
    currentSearch = "";
    window.history.replaceState({}, "", "/dashboard/members");
    renderDirectory("|all|||1|");

    const active = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Active"
    );
    await act(async () => {
      active?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(pushes.at(-1), "/dashboard/members?status=active&page=1");
    assert.equal(window.location.pathname + window.location.search, "/dashboard/members");

    const clear = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Clear filters"
    );
    await act(async () => {
      clear?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.deepEqual(pushes, [
      "/dashboard/members?status=active&page=1",
      "/dashboard/members",
    ]);
    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "true"
    );
    assert.match(container.textContent ?? "", /Ana Horvat/);

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "false"
    );
    assert.doesNotMatch(
      container.querySelector("[role='status']")?.textContent ?? "",
      /could not be updated/
    );

    deferUrlUpdate = false;
    root?.unmount();
    container.remove();
  });

  it("clears pending when an equivalent URL still changes the request key", async () => {
    pushes.length = 0;
    deferUrlUpdate = false;
    currentPath = "/dashboard/members";
    currentSearch = "";
    window.history.replaceState({}, "", "/dashboard/members");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    function Harness() {
      const [key, setKey] = useState("|all|||1|");
      return (
        <Navigation.MembersDirectoryNavigation queryKey={key}>
          <StatusFilter value="all" />
          <Navigation.MembersDirectoryResults>
            <p>Ana Horvat</p>
            <button type="button" onClick={() => setKey("|all|||1|page=1")}>
              Finish equivalent navigation
            </button>
          </Navigation.MembersDirectoryResults>
        </Navigation.MembersDirectoryNavigation>
      );
    }

    await act(async () => {
      root?.render(<Harness />);
    });

    const all = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "All"
    );
    await act(async () => {
      all?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(pushes.at(-1), "/dashboard/members?page=1");
    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "true"
    );
    assert.match(container.textContent ?? "", /Ana Horvat/);

    const finish = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Finish equivalent navigation"
    );
    await act(async () => {
      finish?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "false"
    );

    root?.unmount();
    container.remove();
  });

  it("clears history pending when Back lands on an equivalent members URL", async () => {
    pushes.length = 0;
    deferUrlUpdate = false;
    currentPath = "/dashboard/members";
    currentSearch = "?page=1";
    window.history.replaceState({}, "", "/dashboard/members?page=1");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    function Harness() {
      const [key, setKey] = useState("|all|||1|page=1");
      return (
        <Navigation.MembersDirectoryNavigation queryKey={key}>
          <Navigation.MembersDirectoryResults>
            <p>Ana Horvat</p>
            <button type="button" onClick={() => setKey("|all|||1|")}>
              Finish history navigation
            </button>
          </Navigation.MembersDirectoryResults>
        </Navigation.MembersDirectoryNavigation>
      );
    }

    await act(async () => {
      root?.render(<Harness />);
    });

    await act(async () => {
      currentSearch = "";
      window.history.replaceState({}, "", "/dashboard/members");
      window.dispatchEvent(new window.Event("popstate"));
    });

    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "true"
    );
    assert.match(container.textContent ?? "", /previous search/);

    const finish = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Finish history navigation"
    );
    await act(async () => {
      finish?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "false"
    );
    assert.doesNotMatch(
      container.querySelector("[role='status']")?.textContent ?? "",
      /could not be updated/
    );

    root?.unmount();
    container.remove();
  });

  it("does not restart pending when the current URL is requested after a failed navigation", async () => {
    pushes.length = 0;
    deferUrlUpdate = true;
    currentPath = "/dashboard/members";
    currentSearch = "";
    window.history.replaceState({}, "", "/dashboard/members");
    renderDirectory("|all|||1|");

    const active = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Active"
    );
    await act(async () => {
      active?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    assert.match(
      container.querySelector("[role='status']")?.textContent ?? "",
      /could not be updated/
    );

    const clear = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Clear filters"
    );
    await act(async () => {
      clear?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    assert.deepEqual(pushes, ["/dashboard/members?status=active&page=1"]);
    assert.equal(
      container.querySelector("[data-members-results='true']")?.getAttribute("aria-busy"),
      "false"
    );

    deferUrlUpdate = false;
    root?.unmount();
    container.remove();
  });
});
