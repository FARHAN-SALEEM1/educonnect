import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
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

export const useSession = () => {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
};
