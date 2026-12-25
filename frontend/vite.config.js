import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: mode === "test" ? [] : [react()],

  /**
   * Tests.
   *
   * There was no runner here for a long time and that was defensible: the
   * portal was checked by hand and by the three `check:*` scripts. It stopped
   * being defensible when `src/sentry.js` started making a promise — that a
   * guardian's name, a phone number and anything typed into a form never
   * leave the browser. That promise was verified by driving the real app
   * once, and a thing verified once by hand is a thing that breaks quietly
   * the next time somebody edits the file.
   *
   * In `tests/`, like the backend's, rather than beside the source: the
   * `check:*` scripts walk `src/` and have opinions about what they find
   * there.
   *
   * Two things are deliberately absent, and both have to come back together
   * on the day the first component test is written:
   *
   *   - **No DOM.** Nothing under test needs one — the Sentry module is
   *     plain logic — and a jsdom nobody uses is a dependency nobody audits.
   *     A component test needs `environment: "jsdom"` and the package.
   *
   *   - **No React plugin under test** (see `plugins` above). Vitest 4 runs
   *     its own newer Vite, which warns three times at startup about the
   *     options `@vitejs/plugin-react@4` sets, and a test run that cries
   *     wolf every time teaches everyone to ignore its output. Nothing
   *     under test is JSX, so the plugin is simply not loaded for `test`.
   *     **A component test will not compile until it is**: make `plugins`
   *     unconditional again, and live with the warnings or upgrade the
   *     plugin. `dev` and `build` are untouched either way — the build is
   *     what proves the JSX still compiles.
   */
  test: {
    include: ["tests/**/*.test.js"],
  },
  server: {
    port: 5173,

    /**
     * Hosts this dev server will answer to, beyond localhost.
     *
     * Vite 5.4.12 started refusing requests whose Host header it does not
     * recognise — a DNS-rebinding guard, and a good one. It also means a
     * tunnel gets "Blocked request. This host is not allowed." instead of the
     * app, which is what you hit sharing the dev server with someone.
     *
     * Named rather than opened to everything: `true` here would let any site
     * that can resolve a name to 127.0.0.1 talk to this dev server, and the
     * proxy below would carry it straight to the database.
     */
    allowedHosts: [".ngrok-free.app", ".ngrok.io", ".ngrok.app", ".trycloudflare.com"],
    // Proxy /api to the backend so the browser sees one origin in dev —
    // no CORS preflight, and cookies/headers behave like production.
    proxy: {
      // Port 5001 — the older EduConnect backend on Desktop\educonnect
      // still occupies 5000, so the two can run side by side.
      "/api": {
        target: "http://localhost:5001",
        changeOrigin: true,
      },
    },
  },

  /**
   * The same two settings again, for `vite preview` — the server that serves
   * a built `dist/`.
   *
   * Sharing the dev server through a tunnel does not work: `vite dev` ships
   * the app as hundreds of separate ES modules, and a free tunnel stalls
   * part-way through them, so the visitor gets a blank page. A build is a
   * handful of files instead, which a tunnel carries fine. `vite preview`
   * has its own config though — it inherits nothing from `server` above —
   * so the allowed hosts and the /api proxy have to be repeated here.
   */
  preview: {
    port: 4173,
    allowedHosts: [".ngrok-free.app", ".ngrok.io", ".ngrok.app", ".trycloudflare.com"],
    proxy: {
      "/api": {
        target: "http://localhost:5001",
        changeOrigin: true,
        /**
         * Drop the browser's Origin header before the request leaves here.
         *
         * The browser is making a same-origin call — to this preview server,
         * which then forwards it. Passing its Origin on makes the API judge
         * the request as cross-origin and answer 403, and over a tunnel that
         * origin is a hostname the API has never heard of. Removing it is
         * honest: by this point the proxy is the client.
         */
        configure(proxy) {
          proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
        },
      },
    },
  },
}));
