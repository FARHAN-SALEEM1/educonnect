import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { T } from "./theme";
import { api, setSessionExpiredHandler } from "./api";
import { loadLang, setViewerIsParent } from "./i18n";

export type User = {
  id: string;
  name: string;
  email: string;
  role: "SUPERADMIN" | "ADMIN" | "TEACHER" | "PARENT";
  instituteId?: string | null;
  institute?: { id: string; name: string; logo?: string | null } | null;
};

type Ctx = {
  user: User | null;
  /** True only while the cold start is still deciding — never after. */
  starting: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Ctx | null>(null);

export const SessionProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [starting, setStarting] = useState(true);

  /**
   * A parent opens this app standing at a school gate. Asking for a password
   * every time would make it useless, so the stored refresh token is traded
   * for a session before the first screen is drawn, and the login screen is
   * shown only once that has genuinely failed.
   */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        /**
         * The language is read here rather than in its own effect so that it
         * is settled before the splash comes down. Read afterwards, a
         * guardian who chose Urdu would watch their dashboard draw in English
         * and change under them a moment later.
         */
        const [restored] = await Promise.all([api.restore(), loadLang()]);
        if (alive && restored) setUser(restored.user ?? restored);
      } catch {
        // No session is a normal state, not an error worth showing.
      } finally {
        if (alive) setStarting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => setUser(null));
  }, []);

  /**
   * Only a guardian is owed Urdu — see the note in src/i18n.ts. Told here
   * because this is the one place that knows who is signed in.
   */
  useEffect(() => {
    setViewerIsParent(user?.role === "PARENT");
  }, [user]);

  const signIn = useCallback(async (email: string, password: string) => {
    const next = await api.login(email, password);
    setUser(next);
    return next;
  }, []);

  const signOut = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, []);

  return (
    <SessionContext.Provider value={{ user, starting, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  );
};

/**
 * Which group of screens a viewer belongs in, and the one answer both the
 * root gate and the groups themselves go by.
 *
 * It lived inside the gate's effect, so the groups had no way to ask it and
 * rendered whoever arrived. Having it in two places would be worse than
 * having it in one wrong place: the two would drift, and the drift would
 * show up as somebody seeing a screen that is not theirs.
 *
 * An admin or the platform owner can sign in here — the API lets them — but
 * neither has screens on a phone, so they are given the parent side's
 * notices and messages rather than a blank portal.
 */
export const groupFor = (user: User | null) =>
  !user ? "login" : user.role === "TEACHER" ? "(teacher)" : "(parent)";

/** Where `groupFor` points, as a path to navigate to. */
export const pathFor = (user: User | null) => {
  const group = groupFor(user);
  return group === "login" ? "/login" : `/${group}`;
};

/**
 * What a screen shows while the gate is still deciding, or while it is
 * moving somebody who does not belong here somewhere they do.
 *
 * Deliberately the same spinner the cold start shows, so a redirect looks
 * like the app still loading rather than a screen that flashed and left.
 */
export const Settling = () => (
  <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: T.bg }}>
    <ActivityIndicator size="large" color={T.forest} />
  </View>
);

export const useSession = () => {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
};
