import { useCallback, useState } from "react";

import { fetchAllAssignmentPages } from "../api/planAssignments.js";
import { planPaymentDenial } from "../utils/planAccess.js";
import { useVisiblePolling } from "./useVisiblePolling.js";

export default function useMemberPlanAssignments(loadPlans, errorMessage) {
  const [assignments, setAssignments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [denial, setDenial] = useState(null);

  const load = useCallback(async (signal) => {
    try {
      const rows = await fetchAllAssignmentPages(loadPlans, {}, signal);
      if (signal.aborted) return;
      setAssignments(rows);
      setDenial(null);
      setError(null);
    } catch (requestError) {
      if (signal.aborted) return;
      const paymentDenial = planPaymentDenial(requestError);
      setAssignments([]);
      setDenial(paymentDenial);
      setError(paymentDenial ? null : errorMessage);
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [loadPlans, errorMessage]);

  const refresh = useVisiblePolling(load, { intervalMs: 30_000 });
  return { assignments, isLoading, error, denial, refresh };
}
