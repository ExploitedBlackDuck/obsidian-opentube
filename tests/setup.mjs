// Resolve the host API only inside unit test processes.
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "obsidian") {
      return { url: new URL("./__mocks__/obsidian.ts", import.meta.url).href, shortCircuit: true };
    }
    return next(specifier, context);
  }
});

// The desktop host provides browser timers.
globalThis.window ??= { setTimeout, clearTimeout };
