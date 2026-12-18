import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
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
});
