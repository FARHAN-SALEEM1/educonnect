import { defineConfig } from "vitest/config";

/**
 * Tests for the plain logic in `src/`, and nothing else yet.
 *
 * Deliberately bare, and the limits are worth knowing before the next test is
 * written. There is no React Native transform and no DOM: Vitest runs these
 * files in Node, so a module is testable here only if it imports nothing from
 * `react-native`, `expo-*` or `expo-router`. `src/insight.ts` imports nothing
 * at all, which is why its figures can be pinned cheaply.
 *
 * A screen under `app/` will NOT run here. Importing one pulls in the whole
 * native runtime, which needs a transform, a jsdom-ish environment and a pile
 * of mocks for the native modules. That is a real setup, not a flag — so when
 * the first screen test is wanted, budget for it rather than discovering it
 * half way through.
 *
 * `.mts`, not `.ts`: this package has no "type": "module", so Node loads a
 * bare `.ts` config as CommonJS and Vite warns about the ESM import on every
 * single run. Setting "type": "module" would silence it and change how Metro
 * and Expo read the whole package, which is not a trade worth making for a
 * test config.
 */
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
