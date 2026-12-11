// Modified from the Context module of Valyrian.js by Masquerade Circus (Apache-2.0).
export type ContextScope<T> = {
  readonly key: symbol;
  readonly name: string;
  readonly __type?: T;
};

export type ContextOptions = {
  storeKey: string | symbol;
  getActiveStore?: () => Record<PropertyKey, unknown> | null | undefined;
};

type ScopeMap = Map<symbol, unknown>;
type ActiveStore = Record<PropertyKey, unknown>;
const defaults: ContextOptions = { storeKey: "contextbox" };
let configuredOptions: ContextOptions | undefined;
let applicationValues: ScopeMap | undefined;

export function createContext(options: ContextOptions = defaults): void {
  const { storeKey, getActiveStore } = options;
  if (typeof storeKey !== "symbol" && (typeof storeKey !== "string" || storeKey.trim().length === 0)) {
    throw new TypeError("Contextbox storeKey must be a non-blank string or a symbol");
  }
  if (getActiveStore !== void 0 && typeof getActiveStore !== "function") {
    throw new TypeError("Contextbox getActiveStore must be a function");
  }
  if (configuredOptions) {
    throw new Error("Contextbox is already configured");
  }
  configuredOptions = { storeKey, getActiveStore };
}

export function createContextScope<T>(name: string | symbol): ContextScope<T> {
  if (typeof name === "symbol") {
    return { key: name, name: name.description ?? "" };
  }
  return { key: Symbol(name), name };
}

export function createSharedScope<T>(name: string): ContextScope<T> {
  return { key: Symbol.for(name), name };
}

function getScopeMap(): ScopeMap | undefined;
function getScopeMap(create: typeof createMap): ScopeMap;
function getScopeMap(create?: typeof createMap): ScopeMap | undefined {
  const { getActiveStore, storeKey } = configuredOptions ?? defaults;
  const store = getActiveStore?.();
  if (store === null || store === void 0) {
    return applicationValues ?? create?.();
  }
  if (typeof store !== "object") {
    throw new TypeError("Contextbox getActiveStore must return an object or no active store");
  }
  const slot = Object.getOwnPropertyDescriptor(store, storeKey);
  if (!slot) {
    return create?.({ store, storeKey });
  }
  if (!(slot.value instanceof Map)) {
    throw new TypeError("Contextbox storeKey is already in use by a non-context value");
  }
  return slot.value;
}

export function getContext<T>(scope: ContextScope<T>): T | undefined {
  return getScopeMap()?.get(scope.key) as T | undefined;
}

export function hasContext<T>(scope: ContextScope<T>): boolean {
  return getScopeMap()?.has(scope.key) ?? false;
}

// Only writers can initialize either map.
function createMap(request?: { store: ActiveStore; storeKey: ContextOptions["storeKey"] }): ScopeMap {
  const map: ScopeMap = new Map();
  if (request) {
    Object.defineProperty(request.store, request.storeKey, { value: map, configurable: true, writable: true });
  } else {
    applicationValues = map;
  }
  return map;
}

export function setContext<T>(scope: ContextScope<T>, value: NoInfer<T>): () => void {
  const map = getScopeMap(createMap);
  const { key } = scope;
  const hadPrevious = map.has(key);
  const previous = map.get(key);
  map.set(key, value);

  return () => {
    if (hadPrevious) {
      map.set(key, previous);
    } else {
      map.delete(key);
    }
  };
}

export function runWithContext<T, Result>(
  scope: ContextScope<T>,
  value: NoInfer<T>,
  callback: () => Promise<Result>,
): Promise<Result>;
export function runWithContext<T, Result>(
  scope: ContextScope<T>,
  value: NoInfer<T>,
  callback: () => Result,
): Result;
export function runWithContext<T, Result>(
  scope: ContextScope<T>,
  value: NoInfer<T>,
  callback: () => Result | Promise<Result>,
) {
  const restore = setContext(scope, value);
  let result: Result | Promise<Result>;
  try {
    result = callback();
    if (result instanceof Promise) {
      return result.finally(restore);
    }
  } catch (error) {
    restore();
    throw error;
  }
  restore();
  return result;
}
