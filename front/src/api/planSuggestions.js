import axiosClient from "./axiosClient.js";

const SETTINGS_URL = "/config/plan-suggestions/";
const SUGGESTIONS_URL = "/plan-suggestions/";

export async function getPlanSuggestionSettings(signal) {
  const { data } = await axiosClient.get(SETTINGS_URL, { signal });
  return data;
}

export async function savePlanSuggestionKey(provider, apiKey) {
  const { data } = await axiosClient.patch(SETTINGS_URL, { provider, api_key: apiKey });
  return data;
}

export async function removePlanSuggestionKey() {
  const { data } = await axiosClient.delete(SETTINGS_URL);
  return data;
}

export async function getPlanSuggestionAvailability(signal) {
  const { data } = await axiosClient.get(SUGGESTIONS_URL, { signal });
  return data;
}

export async function suggestPlan(memberId, planType, dietKind, expectedProvider, signal) {
  const payload = { member_id: memberId, plan_type: planType, expected_provider: expectedProvider };
  if (dietKind) payload.diet_kind = dietKind;
  const { data } = await axiosClient.post(SUGGESTIONS_URL, payload, { signal });
  return data;
}
