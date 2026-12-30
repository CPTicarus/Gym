import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  fetchPublicConfig,
  updateBranding,
  updateChatMediaSettings,
  updateMembershipPolicy,
} from "../api/config.js";
import { DEFAULT_BRANDING } from "../config/brand.js";

export const ConfigContext = createContext(null);

// The public configuration drives signup controls and shared gym preferences.
export function ConfigProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const latestRequest = useRef(null);

  const refreshConfig = useCallback(async () => {
    const request = fetchPublicConfig();
    latestRequest.current = request;
    try {
      const current = await request;
      if (latestRequest.current === request) setConfig(current);
      return current;
    } finally {
      if (latestRequest.current === request) setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    refreshConfig().catch(() => {});
  }, [refreshConfig]);

  const branding = useMemo(() => ({ ...DEFAULT_BRANDING, ...config?.branding }), [config?.branding]);

  useEffect(() => {
    if (isLoaded) document.title = `${branding.name} — پنل مدیریت باشگاه`;
  }, [isLoaded, branding.name]);

  async function saveBranding(changes) {
    const overrides = await updateBranding(changes);
    setConfig((current) => ({ ...current, branding: overrides }));
    return { ...DEFAULT_BRANDING, ...overrides };
  }

  async function saveChatMediaSettings(changes) {
    const chatMedia = await updateChatMediaSettings(changes);
    setConfig((current) => ({ ...current, chat_media: chatMedia }));
    return chatMedia;
  }

  async function saveMembershipPolicy(changes) {
    const policy = await updateMembershipPolicy(changes);
    setConfig((current) => ({
      ...current,
      self_signup_enabled: policy.self_signup_enabled,
      member_chooses_trainer: policy.member_chooses_trainer,
      plans_included_in_membership: policy.plans_included_in_membership,
    }));
    // A public read started before the save may still have the old policy.
    refreshConfig().catch(() => {});
    return policy;
  }

  function retryConfig() {
    setIsLoaded(false);
    refreshConfig().catch(() => {});
  }

  const value = {
    isSelfSignup: config?.self_signup_enabled ?? config?.member_signup === "self",
    memberChoosesTrainer: config?.member_chooses_trainer ?? config?.member_signup === "self",
    plansIncludedInMembership: config?.plans_included_in_membership ?? true,
    isLoaded,
    branding,
    hasBranding: Boolean(config?.branding),
    chatMediaMaxSizeMb: config?.chat_media?.chat_media_max_size_mb,
    chatMediaRetentionDays: config?.chat_media?.chat_media_retention_days,
    retryConfig,
    refreshConfig,
    saveBranding,
    saveChatMediaSettings,
    saveMembershipPolicy,
  };
  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}
