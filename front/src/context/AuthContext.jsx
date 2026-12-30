import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { fetchMe, loginRequest, updateMe } from "../api/auth.js";
import { PAYMENT_REQUIRED_EVENT } from "../api/axiosClient.js";
import { clearTokens, getTokens, setTokens } from "../api/tokenStorage.js";
import { useAppConfig } from "../hooks/useAppConfig.js";
import { useVisiblePolling } from "../hooks/useVisiblePolling.js";
import { fullName } from "../utils/format.js";
import { clearGreeting, ensureGreeting, formatGreeting, pickGreeting } from "../utils/greeting.js";
import { decodeJwt } from "../utils/jwt.js";

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { branding: { greetings } } = useAppConfig();
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [greetingIndex, setGreetingIndex] = useState(null);
  const profileRequest = useRef(null);

  const refreshProfile = useCallback(async ({ reusePending = false } = {}) => {
    const { refresh } = getTokens();
    if (reusePending && profileRequest.current?.refresh === refresh) {
      return profileRequest.current.promise;
    }

    const promise = fetchMe().then((profile) => {
      if (profileRequest.current?.promise === promise && getTokens().refresh === refresh) {
        setUser(profile);
      }
      return profile;
    }).finally(() => {
      if (profileRequest.current?.promise === promise) profileRequest.current = null;
    });
    profileRequest.current = { refresh, promise };
    return promise;
  }, []);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      const { access, refresh } = getTokens();
      if (!access || !decodeJwt(access)) {
        clearTokens();
        setIsLoading(false);
        return;
      }

      // Restore the greeting for this session after a reload.
      setGreetingIndex(ensureGreeting());
      try {
        await refreshProfile({ reusePending: true });
      } catch {
        if (active && getTokens().refresh === refresh) {
          clearTokens();
          setUser(null);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, [refreshProfile]);

  const login = useCallback(async (username, password) => {
    const { access, refresh } = await loginRequest(username, password);
    setTokens({ access, refresh });
    setGreetingIndex(pickGreeting());
    try {
      return await refreshProfile();
    } catch (error) {
      if (getTokens().refresh === refresh) clearTokens();
      throw error;
    }
  }, [refreshProfile]);

  const logout = useCallback(() => {
    clearTokens();
    clearGreeting();
    profileRequest.current = null;
    setUser(null);
    setGreetingIndex(null);
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const { refresh } = getTokens();
    const profile = await updateMe(payload);
    if (getTokens().refresh === refresh) {
      // A GET started before the update may still have the older profile.
      profileRequest.current = null;
      setUser(profile);
    }
    return profile;
  }, []);

  const loadMembership = useCallback(
    () => refreshProfile().catch(() => {}),
    [refreshProfile],
  );
  const isMember = user?.role === "member";
  const refreshMembership = useVisiblePolling(loadMembership, { enabled: isMember, intervalMs: 30_000 });

  useEffect(() => {
    if (!isMember) return;
    window.addEventListener(PAYMENT_REQUIRED_EVENT, refreshMembership);
    window.addEventListener("focus", loadMembership);
    return () => {
      window.removeEventListener(PAYMENT_REQUIRED_EVENT, refreshMembership);
      window.removeEventListener("focus", loadMembership);
    };
  }, [isMember, loadMembership, refreshMembership]);

  const value = useMemo(
    () => ({
      user,
      role: user?.role ?? null,
      isAuthenticated: Boolean(user),
      isLoading,
      greeting: greetingIndex === null ? "" : formatGreeting(greetings, greetingIndex, fullName(user)),
      login,
      logout,
      updateProfile,
      refreshProfile,
    }),
    [user, isLoading, greetings, greetingIndex, login, logout, updateProfile, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
