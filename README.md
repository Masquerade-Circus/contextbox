# ContextBox

**ContextBox lets modules share values without passing them through every function call.** Modules read values such as application settings or request metadata through typed keys. A temporary override gives a callback a different value and restores the previous one when the callback finishes. In Node.js, the same API keeps concurrent requests separate when your app gives each request its own store. ContextBox has no runtime dependencies.

## Quick start: override an application setting

```sh
npm install contextbox
```

```js
import { createContextScope, getContext, runWithContext, setContext } from "contextbox";

const outputFormat = createContextScope("report:format");
setContext(outputFormat, "text");

function renderReport() {
  const report = { status: "ready" };
  return getContext(outputFormat) === "json" ? JSON.stringify(report) : `Status: ${report.status}`;
}

console.log(runWithContext(outputFormat, "json", renderReport)); // {"status":"ready"}
console.log(renderReport()); // Status: ready
```

## Choose your entry point

### Node.js and bundlers

The package manifest declares Node.js `>=22.0.0`. The support policy covers only branches in Active LTS or Maintenance LTS, starting with the oldest branch still in LTS that meets the declared minimum. Check the [official Node.js release schedule](https://nodejs.org/en/about/previous-releases#release-schedule) when choosing a version.

Use `contextbox` for compiled JavaScript. In Node.js, `import` loads `dist/index.mjs` and `require` loads `dist/index.js`.

```js
const { createContextScope, hasContext } = require("contextbox");

const featureFlags = createContextScope("featureFlags");
console.log(hasContext(featureFlags)); // false
```

TypeScript declarations are included for both formats: `dist/types/index.d.mts` for ESM and `dist/types/index.d.ts` for CommonJS. Browser bundlers can use the same ESM build as Node.js.

Import the ESM functions you use so a bundler with tree shaking enabled can drop unused operations. What stays in the bundle depends on your bundler and which functions you use.

### Browser script

The minified UMD bundle supports CommonJS and AMD. With neither loader present, a classic script exposes `Contextbox`. Load the versioned bundle from UNPKG before your app code. It needs no other scripts.

```html
<script src="https://unpkg.com/contextbox@1.0.0/dist/index.min.js"></script>
<script>
  const { createContextScope, getContext, hasContext, setContext } = Contextbox;
  const themeKey = Symbol("theme");
  const theme = createContextScope(themeKey);
  const menuTheme = createContextScope(themeKey);
  const independentTheme = createContextScope(Symbol("theme"));

  setContext(theme, "dark");
  console.log(getContext(menuTheme)); // dark
  console.log(hasContext(independentTheme)); // false
</script>
```

### TypeScript source

Use `contextbox/source` with Bun or a tool that transpiles TypeScript dependencies. Use the compiled `contextbox` entry for ordinary Node.js execution.

```ts
import { createContextScope, setContext } from "contextbox/source";

const theme = createContextScope<"light" | "dark">("theme");
setContext(theme, "dark");
```

## Share values within an application

ContextBox keeps one in-memory application map per loaded module instance. In the browser and in Node.js outside an active request, the operations use that map without any setup. In a split browser build, make sure dependencies and chunks resolve `contextbox` to the same module instance if they need to share application values.

Consumers need the same **map** and the same **symbol** to read the same value. Export a scope or its symbol from a common module to share an entry. To recreate a shared key by name, use `createSharedScope()` with an agreed name. A plain string passed to `createContextScope()` makes a fresh symbol each time. Different symbols keep entries separate even if their descriptions match. If two apps use the same module instance and the same symbol, they share the entry.

Loading `contextbox` with both `import` and `require` in Node.js gives you separate application maps and separate one-time configurations, even from the same installation. The UMD bundle and `contextbox/source` also keep their own application maps. ContextBox does not register its maps on `globalThis`. Use a single module instance wherever you need to share application values.

## Keep concurrent Node.js requests separate

Your application or runtime opens a scope and supplies a fresh, mutable store for each request. `getActiveStore` returns the current request's object and uses `null` or `undefined` to signal that no request is active. Once a request store is active, reads and writes use only that store's context map. An entry missing there stays missing even if the application map has a value for it. ContextBox does not open request scopes or install a runtime integration for you.

This ESM example configures ContextBox once with Node's `AsyncLocalStorage`. Both requests use the same key for a log label, but each call to `requests.run()` supplies a separate store.

```js
import { AsyncLocalStorage } from "node:async_hooks";
import { createContext, createContextScope, getContext, runWithContext, setContext } from "contextbox";

const requests = new AsyncLocalStorage();
createContext({
  storeKey: Symbol("demo:request-context"),
  getActiveStore: () => requests.getStore()
});

const logLabel = createContextScope("log:label");
setContext(logLabel, "app");

function runRequest(value, read) {
  return requests.run({}, () => runWithContext(logLabel, value, read));
}

console.log(requests.run({}, () => getContext(logLabel))); // undefined
const results = await Promise.all([
  // Reads in a .then() callback
  runRequest("request-101", () => Promise.resolve().then(() => getContext(logLabel))),
  // Reads after await
  runRequest("request-102", async () => {
    await Promise.resolve();
    return getContext(logLabel);
  })
]);
console.log(results.join(", ")); // request-101, request-102
console.log(getContext(logLabel)); // app
```

Separate module instances in the same JavaScript realm, including ESM and CommonJS, can still share a request map. Configure each instance with the same `storeKey` and a provider that returns the same active store object. Sharing a value in that map also requires the same entry symbol.

## API

### Configure request storage

`createContext(options?: ContextOptions): void` configures the module once and returns no value. Application values work before configuration, and the first valid call preserves any values already stored. Invalid options throw `TypeError` without consuming that one-time call. A later valid call throws and leaves the existing configuration and values in place. Skip `createContext()` if you only need the application map.

```ts
type ContextOptions = {
  storeKey: string | symbol;
  getActiveStore?: () => Record<PropertyKey, unknown> | null | undefined;
};
```

- `storeKey` selects the map within an active store. It must be a non-blank string or a symbol. Calling `createContext()` with no options fixes the configuration to `"contextbox"` with no request provider. In a shared host, reserve a key for ContextBox and use the same key in entries intended to share a request map.
- `getActiveStore` is an optional function that supplies the active store on each read or write. The object must allow ContextBox to add its own map on the first write. Inherited slots are ignored. If the store already has its own property at `storeKey` and that slot does not hold a `Map`, the operation throws `TypeError` rather than replacing it or using the application map. A provider returning a value other than an object, `null`, or `undefined` also causes `TypeError`.

### Choose an entry key

The package exports the types `ContextOptions` and `ContextScope<T>`. Neither key function needs configuration. When sharing a key, agree on `T` across consumers. The key and type parameter do not validate values at runtime.

| Function                                                         | Behavior                                                                                                                                                                   |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createContextScope<T>(name: string \| symbol): ContextScope<T>` | Returns a scope with a fresh `Symbol(name)` for a string, or preserves the exact symbol you pass. With a symbol, the scope's `name` is its description or an empty string. |
| `createSharedScope<T>(name: string): ContextScope<T>`            | Returns a scope keyed by `Symbol.for(name)`. Use a namespaced name to avoid sharing an entry by accident.                                                                  |

### Read, write, and restore values

| Function                                                               | Behavior                                                                                                                                                                                                             |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getContext<T>(scope: ContextScope<T>): T \| undefined`                | Reads the entry in the selected map. Returns `undefined` for a missing entry or a stored `undefined`.                                                                                                                |
| `hasContext<T>(scope: ContextScope<T>): boolean`                       | Checks whether the entry exists in the selected map. A stored `undefined` counts as present.                                                                                                                         |
| `setContext<T>(scope: ContextScope<T>, value: NoInfer<T>): () => void` | Writes the value and returns a restore function. Calling it restores the previous value or removes an entry that was previously absent. It acts on the map you wrote to, even if the active store has since changed. |

```ts
runWithContext<T, Result>(
  scope: ContextScope<T>,
  value: NoInfer<T>,
  callback: () => Promise<Result>,
): Promise<Result>;
runWithContext<T, Result>(
  scope: ContextScope<T>,
  value: NoInfer<T>,
  callback: () => Result,
): Result;
```

`runWithContext()` sets a temporary value and forwards the callback's result. It restores the previous entry when a synchronous callback returns or throws, or when a native promise from the same JavaScript realm fulfills or rejects. It propagates the callback's exception or rejection. For other thenables, including cross-realm promises, restoration happens as soon as the callback returns.

Overlapping overrides of the same entry in the same map share one value. For concurrent work that needs separate values, use separate maps, such as one store per Node.js request. `runWithContext()` changes an entry in the selected map without creating a new request scope.

## Develop

1. Clone the [ContextBox repository on GitHub](https://github.com/Masquerade-Circus/contextbox) or clone your fork.
2. Add or edit the code, tests, or documentation for your change.
3. With npm and Bun available, run these commands from the repository root:

   ```sh
   npm ci
   bun run build
   bun run test
   ```

4. Open a pull request and describe the change and how you checked it.

## License and origin

ContextBox is licensed under Apache-2.0. See [LICENSE](LICENSE).

This code was extracted from the Context module (`valyrian.js/context`) from [Valyrian.js](https://github.com/Masquerade-Circus/valyrian.js) so other frameworks and tools can reuse its scoped values and temporary overrides without the framework.
