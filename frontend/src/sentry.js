import * as Sentry from "@sentry/react";

/**
 * Browser error reporting.
 *
 * With `VITE_SENTRY_DSN` set, errors that reach the top of the React tree or
 * the window are reported. Without it this is inert and the browser console
 * stays the only record — which is every local build, and any deployment that
 * would rather not involve a third party. Same arrangement as the backend's
 * `config/sentry.js`.
 *
 * The browser SDK needs more holding back than the server one did.
 *
 * A server only ever sees a request. A browser sees the screen, and on these
 * portals the screen is a class list, a fee ledger, a page of marks. Three of
 * the SDK's defaults would carry that away on their own, and each is off here
 * for a reason written next to it. The DSN itself ships inside the bundle and
 * is public by design — it permits sending events and nothing else — so it is
 * not a secret, but it is also not something to commit.
 */

/**
 * The page address, with the query string removed.
 *
 * `/reset-password?token=…` is a working credential, and it is in the address
 * bar of every person who follows a reset link. The app clears it from history
 * as soon as it reads it, but an error thrown before that point — a failed
 * chunk load, a bad render — would otherwise report the token to a third
 * party.
 *
 * The path and the hash are kept. Navigation here is `#/students`,
 * `#/fees` — the name of a tab, not the id of a child — and knowing which
 * screen someone was on is most of what makes a browser error legible.
 */
const addressWithoutQuery = (url) => {
  if (typeof url !== "string") return url;
  try {
    const parsed = new URL(url);
    parsed.search = "";
    return parsed.toString();
  } catch {
    // Not parseable: drop everything from the first `?` rather than guess.
    return url.split("?")[0];
  }
};

const scrub = (event) => {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.query_string;
    event.request.url = addressWithoutQuery(event.request.url);
  }

  // `maxBreadcrumbs: 0` already prevents these. Deleting them regardless is
  // what makes the guarantee independent of one option staying at 0.
  delete event.breadcrumbs;

  if (event.user) delete event.user.ip_address;

  return event;
};

const dsn = import.meta.env.VITE_SENTRY_DSN || "";

if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,

    /**
     * Kept for older SDK behaviour, but it is not what does the work.
     *
     * In 11.29.0 `sendDefaultPii` does not feed the data-collection policy
     * at all — `resolveDataCollectionOptions` reads only `dataCollection`,
     * and its own defaults are userInfo, cookies, headers, bodies and query
     * params all ON. Setting this false and assuming the rest followed is
     * the mistake this comment exists to prevent, and `tests/sentry.test.js`
     * is what now stops it being made again.
     */
    sendDefaultPii: false,

    /**
     * The collection policy, stated rather than inherited.
     *
     * `userInfo` is the one that `beforeSend` cannot reach. It does not
     * attach an address to the event — it writes `infer_ip: "auto"` into the
     * envelope's SDK metadata, which tells Sentry's own ingest to take the
     * address from the connection. Scrubbing the event body does nothing
     * about an instruction that is not in the event body. Observed at this
     * version: a report arrived carrying `infer_ip: "auto"` with
     * `sendDefaultPii: false` set.
     *
     * So every parent and teacher using the portal would have had their IP
     * address recorded by a third party. The rest are already stripped in
     * `beforeSend`; naming them here stops them being gathered in the first
     * place, which is the better place to stop them.
     */
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },

    /**
     * No breadcrumbs, and the two integrations that produce the dangerous
     * ones removed outright.
     *
     * `Breadcrumbs` records DOM interaction: which element was clicked, by its
     * text, and which field was typed into, by its name. On a portal that is
     * "clicked Ayesha Siddiqui", "typed in guardian-phone" — a log of a
     * school's afternoon, attached to an unrelated error.
     *
     * `Console` records every `console.*` call, which is how the same thing
     * arrived through a side door on the server. The equivalent leak was
     * observed there and is covered by `backend/tests/sentry.test.js`.
     */
    maxBreadcrumbs: 0,
    integrations: (defaults) =>
      defaults.filter(
        (integration) => !["Breadcrumbs", "Console"].includes(integration.name)
      ),

    /**
     * No session replay and no tracing — by not adding them.
     *
     * Worth stating rather than leaving to silence, because `replayIntegration`
     * is the first thing Sentry's own setup guide suggests, and it records the
     * screen. On these portals that is a video of named children's marks and a
     * school's finances leaving the building. Its masking options are not the
     * answer: the safe version of this feature here is the absent one.
     *
     * Checked, not assumed — neither is in the SDK's defaults at 11.29.0, so
     * these stay off unless someone adds them deliberately.
     */
    tracesSampleRate: 0,

    beforeSend: scrub,
  });
}

export const sentryEnabled = () => Boolean(dsn);

/**
 * Identify who hit the error, without saying who they are.
 *
 * Called after sign-in and again on sign-out. The id is a cuid and the role is
 * a category; the name and email that sit beside them on the user object are
 * not sent, exactly as on the server.
 */
export const identify = (user) => {
  if (!dsn) return;

  if (!user) {
    Sentry.setUser(null);
    Sentry.setTag("role", undefined);
    Sentry.setTag("institute", undefined);
    return;
  }

  Sentry.setUser({ id: user.id });
  Sentry.setTag("role", user.role);
  if (user.instituteId) Sentry.setTag("institute", user.instituteId);
};

export { Sentry };
