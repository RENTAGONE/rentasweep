// Session + runtime config (RS-07 section 5). /api/auth/me is the authority for
// account, plan, hold state and capabilities; /api/config for public runtime config.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { getConfig, getMe, logout as apiLogout } from "../api/endpoints.ts";
import { resetUnauthenticatedLatch, setUnauthenticatedHandler } from "../api/client.ts";
import type { Me, PublicConfig } from "../api/types.ts";
import { ApiError } from "../lib/errors.ts";
import { resolveCapabilities } from "../lib/capabilities.ts";
import type { Capabilities } from "../lib/capabilities.ts";

const SIGNED_OUT_CODES = new Set(["SESSION_MISSING", "SESSION_EXPIRED", "TOKEN_ROTATED"]);

/** A missing or ended session, including the legacy 403 "session not found" shape. */
function signedOut(err: ApiError): boolean {
  return err.kind === "unauthenticated" || SIGNED_OUT_CODES.has(err.code) || (err.status === 403 && !err.code);
}

export type SessionStatus = "loading" | "authed" | "anon" | "error";

export interface SessionApi {
  status: SessionStatus;
  me: Me | null;
  config: PublicConfig | null;
  configError: boolean;
  caps: Capabilities;
  /** Changes are paused: account hold, suspension or maintenance. Server stays authoritative. */
  readOnly: boolean;
  readOnlyReason: string;
  error: ApiError | null;
  refresh: () => Promise<void>;
  signOut: () => Promise<boolean>;
  markSignedIn: () => Promise<void>;
}

const Ctx = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const [cfg, who] = await Promise.allSettled([getConfig(), getMe({ coordinate401: false })]);
    if (!alive.current) return;
    if (cfg.status === "fulfilled") {
      setConfig(cfg.value);
      setConfigError(false);
    } else {
      // Do not substitute permissive defaults: unknown config hides uncertain features.
      setConfig(null);
      setConfigError(true);
    }
    if (who.status === "fulfilled" && who.value && typeof who.value.email === "string") {
      setMe(who.value);
      setError(null);
      setStatus("authed");
      resetUnauthenticatedLatch();
    } else if (who.status === "rejected" && who.reason instanceof ApiError && signedOut(who.reason)) {
      setMe(null);
      setError(null);
      setStatus("anon");
    } else {
      setMe(null);
      setError(who.status === "rejected" && who.reason instanceof ApiError ? who.reason : new ApiError({ status: 0, code: "MALFORMED", message: "" }));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    // One coordinated sign-out when any later request returns 401 (no redirect loops).
    setUnauthenticatedHandler(() => {
      setMe(null);
      setStatus("anon");
    });
    return () => {
      alive.current = false;
      setUnauthenticatedHandler(null);
    };
  }, [load]);

  const signOut = useCallback(async () => {
    try {
      await apiLogout();
    } catch (err) {
      // Do not claim the server session ended if the call failed.
      if (!(err instanceof ApiError) || err.kind !== "unauthenticated") return false;
    }
    setMe(null);
    setStatus("anon");
    return true;
  }, []);

  const caps = useMemo(() => resolveCapabilities(me, config), [me, config]);
  const maintenance = config?.maintenance_mode === true;
  const readOnly = caps.onHold || caps.suspended || maintenance;
  const readOnlyReason = caps.suspended ? "This account is suspended." : caps.onHold ? "This account is on hold." : maintenance ? "RentaSweep is under maintenance." : "";

  const value: SessionApi = {
    status,
    me,
    config,
    configError,
    caps,
    readOnly,
    readOnlyReason,
    error,
    refresh: load,
    signOut,
    markSignedIn: load,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("SessionProvider missing");
  return v;
}
