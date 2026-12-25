import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * The EduConnect API, as a phone talks to it.
 *
 * Same server and same endpoints as the web app — nothing here is a mobile
 * variant of a feature. The one thing that differs is where the session is
 * kept, and that difference is forced: a browser gets its refresh token in an
 * httpOnly cookie it cannot read, and React Native has no cookie store the
 * app controls.
 *
 * So the app announces itself with `X-EduConnect-Client: mobile`, the server
 * hands the refresh token back in the login body instead of a cookie, and it
 * lives here in the device keystore — Keychain on iOS, EncryptedSharedPrefs
 * on Android — where another app on the phone cannot read it. The server side
 * of that bargain, and why it does not reopen an old hole, is written out in
 * `backend/src/controllers/auth.controller.js` and held down by
 * `backend/tests/mobilesession.test.js`.
 */

const REFRESH_KEY = "educonnect.refresh";

/**
 * Where the refresh token is kept, which depends on what the platform has.
 *
 * On a phone it is the device keystore, and that is the product: Keychain on
 * iOS, EncryptedSharedPreferences on Android, unreadable by other apps and
 * surviving a restart, so a parent is not asked for a password every morning.
 *
 * `expo-secure-store` has no web implementation at all — it throws. The web
 * build exists so this app can be run and checked in a browser during
 * development, and the honest answer there is to keep the token in memory
 * and nowhere else: `localStorage` would hold a seven-day credential that any
 * injected script could read, which is the exact trade the API refuses to
 * make for the web portal. So on web the session lasts as long as the tab,
 * and that is a limit of the browser, not a bug to work around.
 */
const keystore = {
  available: Platform.OS !== "web",
  memory: null as string | null,

  async get() {
    if (!this.available) return this.memory;
    try {
      const stored = await SecureStore.getItemAsync(REFRESH_KEY);
      if (stored) return stored;
    } catch {
      // Fall through: a keystore that cannot be read is the same to us as a
      // keystore that could not be written.
    }
    /**
     * The memory fallback `set` leaves behind, which this used to ignore.
     *
     * On a phone whose keystore refuses the write, `set` keeps the token
     * here and promises the session lasts until the app closes. It did not:
     * every read went to the keystore, found nothing, and returned null, so
     * the first refresh after the access token expired signed the reader out
     * mid-use. On a working phone this is null and nothing changes.
     */
    return this.memory;
  },
  async set(value: string) {
    if (!this.available) {
      this.memory = value;
      return;
    }
    try {
      await SecureStore.setItemAsync(REFRESH_KEY, value);
    } catch {
      // A phone with no keystore is not a phone we can keep signed in, but it
      // can still be used until the app is closed.
      this.memory = value;
    }
  },
  async clear() {
    this.memory = null;
    if (!this.available) return;
    await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {});
  },
};

/**
 * Where the API lives.
 *
 * `EXPO_PUBLIC_API_URL` wins, so a build can be pointed at production without
 * touching code. Failing that, a development build borrows the host serving
 * the bundle — a phone on the same wi-fi cannot reach "localhost", that being
 * the phone itself, but it can reach the laptop Expo already told it about.
 */
const inferredHost = () => {
  const uri =
    Constants.expoConfig?.hostUri ??
    // Older Expo clients keep it here instead.
    (Constants as unknown as { manifest?: { debuggerHost?: string } }).manifest?.debuggerHost;
  const host = String(uri ?? "").split(":")[0];
  return host ? `http://${host}:5001/api` : null;
};

export const BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ?? inferredHost() ?? "http://localhost:5001/api";

/** In memory only, like the web app: it dies with the process, and should. */
let accessToken: string | null = null;

export class ApiError extends Error {
  status: number;
  errors?: unknown;
  isNetwork: boolean;
  constructor(status: number, message: string, errors?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
    this.isNetwork = status === 0;
  }
}

const UNREACHABLE =
  "Can't reach EduConnect. Check your internet connection and try again.";

export const session = {
  get access() {
    return accessToken;
  },
  async save(tokens: { accessToken?: string; refreshToken?: string }) {
    if (tokens.accessToken) accessToken = tokens.accessToken;
    if (tokens.refreshToken) await keystore.set(tokens.refreshToken);
  },
  async storedRefresh() {
    return keystore.get();
  },
  async clear() {
    accessToken = null;
    await keystore.clear();
  },
};

/** Called when the session is gone for good, so the app can show the login screen. */
let onSessionExpired: () => void = () => {};
export const setSessionExpiredHandler = (fn: () => void) => {
  onSessionExpired = fn;
};

const headers = (withAuth: boolean): Record<string, string> => ({
  "Content-Type": "application/json",
  "X-EduConnect-Client": "mobile",
  ...(withAuth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
});

const parse = async (res: Response) => {
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.status, "The server sent something unreadable.");
  }
  if (!res.ok) {
    throw new ApiError(res.status, body?.message ?? `Request failed (${res.status})`, body?.errors);
  }
  const data = body?.data ?? null;
  /*
   * Keep `meta` reachable, as the web client does. A paginated list needs
   * `meta.total` to tell a complete answer from the first page of one, and
   * dropping it here left every caller unable to know the difference.
   */
  if (body?.meta && data && typeof data === "object") {
    return Object.assign(Array.isArray(data) ? [...data] : { ...data }, { meta: body.meta });
  }
  return data;
};

/**
 * One refresh at a time.
 *
 * Six tabs of a dashboard load at once; if each noticed its own 401 and
 * refreshed, they would rotate one another's tokens and the reuse detector on
 * the server would — correctly — decide the account had been stolen and sign
 * the parent out of everything.
 */
let refreshing: Promise<boolean> | null = null;

const refreshSession = async (): Promise<boolean> => {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const refreshToken = await session.storedRefresh();
    if (!refreshToken) return false;
    try {
      const res = await fetch(`${BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: headers(false),
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        await session.clear();
        return false;
      }
      const body = await res.json();
      await session.save(body.data);
      return true;
    } catch {
      // Offline is not an expired session — keep the token and let the caller
      // report a network problem, so a tunnel ride does not sign anyone out.
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
};

const call = async (method: string, path: string, body?: unknown, retry = true): Promise<any> => {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: headers(true),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }

  if (res.status === 401 && retry) {
    if (await refreshSession()) return call(method, path, body, false);
    onSessionExpired();
  }
  return parse(res);
};

const query = (params?: Record<string, unknown>) => {
  if (!params) return "";
  const q = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return q ? `?${q}` : "";
};

/** Rows per request while paging. The server caps a page at 200. */
const PAGE = 100;

/**
 * Every page of a paginated list, concatenated.
 *
 * Stops on the first page that comes back empty or in an unexpected shape, so
 * a server that disagrees about `meta.total` ends the loop instead of running
 * it forever.
 */
const listAll = async (path: string, params?: Record<string, unknown>) => {
  const first: any = await call("GET", path + query({ ...params, page: 1, limit: PAGE }));
  if (!Array.isArray(first)) return first;
  const rows = [...first];
  // Narrowing to any[] above hides the meta the parser attached to it.
  const total: number = (first as { meta?: { total?: number } }).meta?.total ?? rows.length;
  for (let page = 2; rows.length < total; page += 1) {
    const next: any = await call("GET", path + query({ ...params, page, limit: PAGE }));
    if (!Array.isArray(next) || next.length === 0) break;
    rows.push(...next);
  }
  return rows;
};

export const api = {
  async login(email: string, password: string) {
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: headers(false),
        body: JSON.stringify({ email, password }),
      });
    } catch {
      throw new ApiError(0, UNREACHABLE);
    }
    const data = await parse(res);
    await session.save(data);
    return data.user;
  },

  /** On a cold start: trade the stored token for a session, or admit there is none. */
  async restore() {
    if (!(await session.storedRefresh())) return null;
    if (!(await refreshSession())) return null;
    return call("GET", "/auth/me");
  },

  async logout() {
    const refreshToken = await session.storedRefresh();
    await call("POST", "/auth/logout", { refreshToken }).catch(() => {});
    await session.clear();
  },

  get: (path: string, params?: Record<string, unknown>) => call("GET", path + query(params)),
  post: (path: string, body?: unknown) => call("POST", path, body ?? {}),
  patch: (path: string, body?: unknown) => call("PATCH", path, body ?? {}),

  // ── the screens ──────────────────────────────────────────────────
  parentDashboard: () => call("GET", "/dashboard/parent"),
  /**
   * Work out this child's insights now.
   *
   * Insights are a stored table and only this call writes it, so until
   * something asks, a marked child comes back with an empty list — which the
   * screens cannot tell apart from a clean bill of health.
   */
  refreshInsights: (studentId: string) => call("POST", `/students/${studentId}/insights`),
  teacherDashboard: () => call("GET", "/dashboard/teacher"),
  myChildren: () => call("GET", "/parents/me/children"),
  myClasses: () => call("GET", "/teachers/me/classes"),
  /*
   * Paginated lists, fetched whole.
   *
   * The server answers 25 rows unless asked for more. The app asked for none
   * and showed what came back, so a parent past their twenty-fifth message,
   * or a school past its twenty-fifth notice, was shown a prefix of the list
   * with nothing to say so and no way to reach the rest. The web portal has
   * always paged through these.
   */
  notices: (params?: Record<string, unknown>) => listAll("/notices", params),
  messages: (params?: Record<string, unknown>) => listAll("/messages", params),
  sendMessage: (payload: unknown) => call("POST", "/messages", payload),
  contacts: () => call("GET", "/messages/contacts"),
  fees: (params?: Record<string, unknown>) => listAll("/fees", params),
  /* Paginated too (the register runs to thousands of rows across a term), so
     it pages like the lists above rather than quietly answering with 25. */
  attendance: (params?: Record<string, unknown>) => listAll("/attendance", params),
  register: (grade: string, section: string, date: string) =>
    call("GET", "/attendance/register" + query({ grade, section, date })),
  markAttendance: (date: string, records: unknown[]) =>
    call("POST", "/attendance/bulk", { date, records }),
  gradebook: (params?: Record<string, unknown>) =>
    call("GET", "/assessments/gradebook" + query(params)),
  submitGrades: (payload: unknown) => call("POST", "/assessments/bulk", payload),

  /**
   * The school's current year, and the exam terms inside it.
   *
   * Two calls because the terms hang off a session id. Reading the session
   * is open to anyone signed into the school; reading its terms is allowed
   * to teachers, which is what grade entry needs — a school names its own
   * terms, so they cannot be written down here.
   */
  currentSession: () => call("GET", "/institutes/me/session"),
  sessionTerms: (sessionId: string) =>
    call("GET", `/institutes/me/sessions/${sessionId}/terms`),

  // ── the screens the web portal has and this app was missing ──────
  attendanceSummary: (params?: Record<string, unknown>) =>
    call("GET", "/attendance/summary" + query(params)),
  /**
   * The timetable, scoped by the server to what the caller may see: a parent
   * gets their own children's classes, a teacher their own lessons. The
   * admin-only /timetable/schedule route would 403 for both.
   */
  timetable: (params?: Record<string, unknown>) =>
    call("GET", "/timetable" + query(params)),

  // ── the signed-in account ────────────────────────────────────────
  me: () => call("GET", "/auth/me"),
  updateProfile: (payload: unknown) => call("PATCH", "/auth/me", payload),
  /**
   * Changing the password revokes every session the account had — this one
   * included — and the API hands back a replacement in the same response.
   * Saving it is what keeps the parent signed in; without this the next
   * request would carry a token whose refresh token no longer exists, and the
   * app would throw them out for doing the right thing.
   */
  async changePassword(currentPassword: string, newPassword: string) {
    const data = await call("POST", "/auth/change-password", {
      currentPassword,
      newPassword,
    });
    await session.save(data);
    return data;
  },
};
