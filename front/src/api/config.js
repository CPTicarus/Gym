import axiosClient from "./axiosClient.js";

export async function fetchPublicConfig() {
  const { data } = await axiosClient.get("/config/");
  return data;
}

export async function fetchMembershipPolicy(signal) {
  const { data } = await axiosClient.get("/config/membership-policy/", { signal });
  return data;
}

export async function updateMembershipPolicy(changes) {
  const { data } = await axiosClient.patch("/config/membership-policy/", changes);
  return data;
}

export async function updateBranding(changes) {
  const { data } = await axiosClient.patch("/config/branding/", changes);
  return data;
}

export async function updateChatMediaSettings(changes) {
  const { data } = await axiosClient.patch("/config/chat-media/", changes);
  return data;
}
