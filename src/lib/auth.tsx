import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Me } from "@/types";
import { currentUser, setCurrentUser, signOut } from "./local-auth";
import { supabaseEnvReady } from "./supabase";
import { supabaseCurrentUser, supabaseSignOut } from "./supabase-auth";

interface AuthCtx {
  me: Me | null;
  loaded: boolean;
  refresh: () => Promise<Me | null>;
  setMe: (m: Me | null) => void;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      if (supabaseEnvReady) {
        const remote = await supabaseCurrentUser();
        setMeState(remote);
        return remote;
      }
      const current = currentUser();
      setMeState(current);
      return current;
    } catch {
      setMeState(null);
      return null;
    } finally {
      setLoaded(true);
    }
  }, []);

  const setMe = useCallback((user: Me | null) => {
    try {
      if (supabaseEnvReady) {
        if (!user) void supabaseSignOut();
        setMeState(user);
        return;
      }
      if (user) setCurrentUser(user);
      else signOut();
      setMeState(user);
    } catch (error) {
      if (user) {
        setMeState(user);
        return;
      }
      throw error;
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return <Ctx.Provider value={{ me, loaded, refresh, setMe }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth hors AuthProvider");
  return c;
}
