/**
 * Abasa Pulse persistence helpers.
 * Run: npx --yes tsx app/dashboard/_lib/abasa-pulse-persistence.test.ts
 */

import assert from "node:assert/strict";

import {
  collapsedStorageKey,
  defaultCollapsedPreference,
  readCollapsedPreference,
  writeCollapsedPreference,
} from "@/app/dashboard/_lib/abasa-pulse-persistence";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function withMatchMedia(matches: boolean, fn: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      matchMedia: () => ({ matches }),
    },
  });
  try {
    fn();
  } finally {
    if (previous) {
      Object.defineProperty(globalThis, "window", previous);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).window;
    }
  }
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
};

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

function withSessionStorage(
  storage: StorageLike | undefined,
  fn: () => void
) {
  const previousDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "sessionStorage"
  );

  if (storage === undefined) {
    // Simulate environments where sessionStorage is missing.
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).sessionStorage;
    } catch {
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        value: undefined,
      });
    }
  } else {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: storage,
    });
  }

  try {
    fn();
  } finally {
    if (previousDescriptor) {
      Object.defineProperty(globalThis, "sessionStorage", previousDescriptor);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).sessionStorage;
    }
  }
}

const USER_A = "user-aaa";
const USER_B = "user-bbb";

pass("collapsedStorageKey is scoped by userId", () => {
  assert.equal(
    collapsedStorageKey(USER_A),
    `abasa-pulse:collapsed:${USER_A}`
  );
  assert.equal(
    collapsedStorageKey(USER_B),
    `abasa-pulse:collapsed:${USER_B}`
  );
  assert.notEqual(collapsedStorageKey(USER_A), collapsedStorageKey(USER_B));
});

pass("defaultCollapsedPreference is the compact ticker on every viewport", () => {
  withMatchMedia(true, () => {
    assert.equal(defaultCollapsedPreference(), true);
  });
  withMatchMedia(false, () => {
    assert.equal(defaultCollapsedPreference(), true);
  });
});

pass("readCollapsedPreference defaults to the compact ticker when unset", () => {
  const memory = createMemoryStorage();
  withMatchMedia(false, () => {
    withSessionStorage(memory, () => {
      assert.equal(readCollapsedPreference(USER_A), true);
    });
  });
});

pass("readCollapsedPreference defaults to collapsed on mobile when unset", () => {
  const memory = createMemoryStorage();
  withMatchMedia(true, () => {
    withSessionStorage(memory, () => {
      assert.equal(readCollapsedPreference(USER_A), true);
    });
  });
});

pass("write then read round-trips collapsed boolean only", () => {
  const memory = createMemoryStorage();
  withMatchMedia(false, () => {
    withSessionStorage(memory, () => {
      writeCollapsedPreference(USER_A, true);
      assert.equal(readCollapsedPreference(USER_A), true);
      assert.equal(
        memory.getItem(collapsedStorageKey(USER_A)),
        "true"
      );

      writeCollapsedPreference(USER_A, false);
      assert.equal(readCollapsedPreference(USER_A), false);
      assert.equal(
        memory.getItem(collapsedStorageKey(USER_A)),
        "false"
      );

      // Only the collapsed flag is stored — no metrics keys.
      assert.equal(memory.store.size, 1);
      for (const key of Array.from(memory.store.keys())) {
        assert.match(key, /^abasa-pulse:collapsed:/);
        assert.doesNotMatch(key, /members|sessions|metrics/i);
      }
    });
  });
});

pass("preferences are isolated per userId", () => {
  const memory = createMemoryStorage();
  withMatchMedia(false, () => {
    withSessionStorage(memory, () => {
      writeCollapsedPreference(USER_A, true);
      writeCollapsedPreference(USER_B, false);
      assert.equal(readCollapsedPreference(USER_A), true);
      assert.equal(readCollapsedPreference(USER_B), false);
    });
  });
});

pass("read treats non-true stored values as open (false)", () => {
  const memory = createMemoryStorage();
  withMatchMedia(false, () => {
    withSessionStorage(memory, () => {
      memory.setItem(collapsedStorageKey(USER_A), "yes");
      assert.equal(readCollapsedPreference(USER_A), false);
      memory.setItem(collapsedStorageKey(USER_A), "");
      assert.equal(readCollapsedPreference(USER_A), false);
    });
  });
});

pass("readCollapsedPreference uses viewport default when storage throws", () => {
  const throwing: StorageLike = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {},
    clear() {},
  };

  withMatchMedia(false, () => {
    withSessionStorage(throwing, () => {
      assert.equal(readCollapsedPreference(USER_A), true);
    });
  });
  withMatchMedia(true, () => {
    withSessionStorage(throwing, () => {
      assert.equal(readCollapsedPreference(USER_A), true);
    });
  });
});

pass("writeCollapsedPreference swallows storage errors", () => {
  const throwing: StorageLike = {
    getItem() {
      return null;
    },
    setItem() {
      throw new Error("private mode");
    },
    removeItem() {},
    clear() {},
  };

  withSessionStorage(throwing, () => {
    assert.doesNotThrow(() => writeCollapsedPreference(USER_A, true));
  });
});

pass("missing sessionStorage uses viewport default / no-op write", () => {
  withMatchMedia(false, () => {
    withSessionStorage(undefined, () => {
      assert.equal(readCollapsedPreference(USER_A), true);
      assert.doesNotThrow(() => writeCollapsedPreference(USER_A, true));
    });
  });
});

console.log("All abasa-pulse-persistence tests passed.");
