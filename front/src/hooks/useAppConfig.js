import { useContext, useEffect } from "react";

import { ConfigContext } from "../context/ConfigContext.jsx";

export function useAppConfig() {
  const ctx = useContext(ConfigContext);
  if (!ctx) {
    throw new Error("useAppConfig must be used within a ConfigProvider");
  }
  return ctx;
}

export function useRefreshConfigOnFocus(enabled = true) {
  const { refreshConfig } = useAppConfig();

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => refreshConfig().catch(() => {});
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [enabled, refreshConfig]);
}
