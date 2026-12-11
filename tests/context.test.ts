import { beforeAll, describe, expect, test as it } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { createContext, createContextScope, getContext, hasContext, runWithContext, setContext } from "../src/index";
import { locale as applicationLocale, readLocale } from "./fixtures/application-context";

const requests = new AsyncLocalStorage<Record<PropertyKey, unknown> | number>();
const storeKey = "contextbox-tests:requests";

beforeAll(() => {
  // Check invalid options before the one successful configuration of this module.
  expect(() => createContext({ storeKey: " " })).toThrow(TypeError);
  expect(() => createContext({ storeKey, getActiveStore: false as never })).toThrow(TypeError);
  createContext({
    storeKey,
    getActiveStore: () => requests.getStore() as Record<PropertyKey, unknown> | undefined,
  });
});

describe("Contextbox application context", () => {
  it("keeps same-name private scopes independent", () => {
    const first = createContextScope<string>("app:locale");
    const second = createContextScope<string>("app:locale");
    const restore = setContext(first, "es");

    try {
      expect(getContext(second)).toBeUndefined();
      expect(hasContext(second)).toBe(false);
      expect(getContext(first)).toBe("es");
    } finally {
      restore();
    }
  });

  it("keeps distinct symbols independent even when they have the same description", () => {
    const first = createContextScope<string>(Symbol("app:locale"));
    const second = createContextScope<string>(Symbol("app:locale"));
    const restore = setContext(first, "es");

    try {
      expect(getContext(second)).toBeUndefined();
      expect(hasContext(second)).toBe(false);
      expect(getContext(first)).toBe("es");
    } finally {
      restore();
    }
  });

  it("restores the previous value when a synchronous callback throws", () => {
    const locale = createContextScope<string>("app:locale");
    const restore = setContext(locale, "es");
    const failure = new Error("callback failed");

    try {
      let caught: unknown;
      try {
        runWithContext(locale, "fr", () => {
          expect(getContext(locale)).toBe("fr");
          throw failure;
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBe(failure);
      expect(getContext(locale)).toBe("es");
    } finally {
      restore();
    }
  });

  it("restores the previous value when an asynchronous callback rejects", async () => {
    const locale = createContextScope<string>("app:locale");
    const restore = setContext(locale, "es");
    const failure = new Error("callback failed");

    try {
      const result = runWithContext(locale, "fr", async () => {
        await Promise.resolve();
        expect(getContext(locale)).toBe("fr");
        throw failure;
      });

      await expect(result).rejects.toBe(failure);
      expect(getContext(locale)).toBe("es");
    } finally {
      restore();
    }
  });

  it("restores both an overwritten value and an originally absent entry", () => {
    const locale = createContextScope<string>("app:locale");
    const restoreOriginal = setContext(locale, "es");

    try {
      const restoreOverride = setContext(locale, "fr");
      try {
        expect(getContext(locale)).toBe("fr");
        expect(hasContext(locale)).toBe(true);
      } finally {
        restoreOverride();
      }
      expect(getContext(locale)).toBe("es");
    } finally {
      restoreOriginal();
    }

    expect(getContext(locale)).toBeUndefined();
    expect(hasContext(locale)).toBe(false);
  });

  it("returns the synchronous callback result and clears its temporary value", () => {
    const locale = createContextScope<string>("app:locale");
    const result = runWithContext(locale, "es", () => getContext(locale));

    expect(result).toBe("es");
    expect(getContext(locale)).toBeUndefined();
    expect(hasContext(locale)).toBe(false);
  });

  it("keeps a temporary value across an await and clears it after fulfillment", async () => {
    const locale = createContextScope<string>("app:locale");
    const result = await runWithContext(locale, "es", async () => {
      await Promise.resolve();
      return getContext(locale);
    });

    expect(result).toBe("es");
    expect(getContext(locale)).toBeUndefined();
    expect(hasContext(locale)).toBe(false);
  });

  it("shares the common exported scope with another module of the application", () => {
    const restore = setContext(applicationLocale, "es");

    try {
      expect(readLocale()).toBe("es");
    } finally {
      restore();
    }

    expect(readLocale()).toBeUndefined();
  });

  it("shares an application entry between scopes created from the same symbol", () => {
    const key = Symbol("app:locale");
    const writerLocale = createContextScope<string>(key);
    const readerLocale = createContextScope<string>(key);

    runWithContext(writerLocale, "es", () => {
      expect(getContext(readerLocale)).toBe("es");
      expect(hasContext(readerLocale)).toBe(true);
    });

    expect(hasContext(readerLocale)).toBe(false);
  });
});

describe("Contextbox request context", () => {
  it("rejects reconfiguration without replacing the application map or the request provider", () => {
    const locale = createContextScope<string>("app:configuration-locale");
    const restore = setContext(locale, "es");

    try {
      expect(() => createContext({ storeKey: "app:replacement", getActiveStore: () => ({}) })).toThrow();
      expect(getContext(locale)).toBe("es");
      requests.run({}, () => {
        expect(getContext(locale)).toBeUndefined();
        expect(runWithContext(locale, "fr", () => getContext(locale))).toBe("fr");
      });
      expect(getContext(locale)).toBe("es");
    } finally {
      restore();
    }
  });

  it("never uses the application for an invalid active store", () => {
    const locale = createContextScope<string>("app:locale");
    const restore = setContext(locale, "es");
    try {
      requests.run(0, () => {
        expect(() => setContext(locale, "fr")).toThrow(TypeError);
      });
      expect(getContext(locale)).toBe("es");
    } finally {
      restore();
    }
  });

  it("keeps application values outside requests without falling back inside one", () => {
    const locale = createContextScope<string>("app:locale");
    const restore = setContext(locale, "es");

    try {
      expect(getContext(locale)).toBe("es");
      requests.run({}, () => {
        expect(getContext(locale)).toBeUndefined();
        expect(hasContext(locale)).toBe(false);
        setContext(locale, "fr");
        expect(getContext(locale)).toBe("fr");
      });

      expect(getContext(locale)).toBe("es");
      requests.run({}, () => {
        expect(getContext(locale)).toBeUndefined();
        expect(hasContext(locale)).toBe(false);
      });
    } finally {
      restore();
    }
  });

  it("restores a request entry even when cleanup runs outside that request", () => {
    const store = {};
    const locale = createContextScope<string | undefined>("app:restore-locale");
    const clearApplication = setContext(locale, "es");

    try {
      const restore = requests.run(store, () => {
        setContext(locale, void 0);
        return setContext(locale, "fr");
      });
      expect(getContext(locale)).toBe("es");
      restore();
      expect(getContext(locale)).toBe("es");
      requests.run(store, () => {
        expect(getContext(locale)).toBeUndefined();
        expect(hasContext(locale)).toBe(true);
      });
    } finally {
      clearApplication();
    }
  });

  it("rejects a conflicting store slot without replacing it or writing to the application", () => {
    const store = { [storeKey]: "owned by the host" };
    const locale = createContextScope<string>("app:collision-locale");
    const restore = setContext(locale, "es");

    try {
      requests.run(store, () => {
        expect(() => getContext(locale)).toThrow(TypeError);
        expect(() => setContext(locale, "fr")).toThrow(TypeError);
      });
      expect(store[storeKey]).toBe("owned by the host");
      expect(getContext(locale)).toBe("es");
    } finally {
      restore();
    }
  });

  it("ignores inherited store slots instead of sharing context through a prototype", () => {
    const outer = {};
    const inner = Object.create(outer);
    const locale = createContextScope<string>("app:inherited-locale");

    requests.run(outer, () => {
      runWithContext(locale, "es", () => {
        requests.run(inner, () => {
          expect(getContext(locale)).toBeUndefined();
          setContext(locale, "fr");
          expect(getContext(locale)).toBe("fr");
        });
        expect(getContext(locale)).toBe("es");
      });
    });
  });

  it("isolates overlapping requests that use the same symbol", async () => {
    const locale = createContextScope<string>(Symbol("app:locale"));
    const runRequest = (value: string) =>
      requests.run({}, () =>
        runWithContext(locale, value, async () => {
          // Both requests write before either reads after the microtask boundary.
          await Promise.resolve();
          return getContext(locale);
        }),
      );

    const first = runRequest("es");
    const second = runRequest("fr");
    const applicationValue = getContext(locale);
    const [firstValue, secondValue] = await Promise.all([first, second]);

    expect(firstValue).toBe("es");
    expect(secondValue).toBe("fr");
    expect(applicationValue).toBeUndefined();
  });

  it("keeps distinct symbols separate in the same request", () => {
    const locale = createContextScope<string>(Symbol("app:locale"));
    const otherLocale = createContextScope<string>(Symbol("app:locale"));

    requests.run({}, () => {
      setContext(locale, "es");

      expect(getContext(otherLocale)).toBeUndefined();
      expect(getContext(locale)).toBe("es");
    });
  });

  it("shares a request entry when both consumers use the same registered symbol", () => {
    const writerLocale = createContextScope<string>(Symbol.for("contextbox-tests:request-locale"));
    const readerLocale = createContextScope<string>(Symbol.for("contextbox-tests:request-locale"));

    requests.run({}, () => {
      const restore = setContext(writerLocale, "es");
      try {
        expect(getContext(readerLocale)).toBe("es");
        expect(hasContext(readerLocale)).toBe(true);
      } finally {
        restore();
      }

      expect(getContext(readerLocale)).toBeUndefined();
      expect(hasContext(readerLocale)).toBe(false);
    });
  });
});
