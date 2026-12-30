import axiosClient from "./axiosClient.js";

export async function saveAssignmentQuote(kind, id, quote) {
  const { data } = await axiosClient.patch(`/${kind}-assignments/${id}/`, quote);
  return data;
}

export async function recordAssignmentPayment(kind, id) {
  const { data } = await axiosClient.post(`/${kind}-assignments/${id}/record-payment/`);
  return data;
}

export async function fetchAllAssignmentPages(listAssignments, params = {}, signal) {
  const assignments = [];
  let page = 1;
  let hasNext;
  do {
    const data = await listAssignments({ ...params, page }, signal);
    assignments.push(...(data.results ?? data));
    hasNext = Boolean(data.next);
    page += 1;
  } while (hasNext);
  return assignments;
}
