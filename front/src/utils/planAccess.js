export const PLAN_ACCESS = {
  AVAILABLE: "available",
  MEMBERSHIP_REQUIRED: "membership_payment_required",
  PAYMENT_REQUIRED: "plan_payment_required",
  PRICE_PENDING: "plan_price_pending",
};

export function hasPlanContent(assignment) {
  return assignment?.access_status === PLAN_ACCESS.AVAILABLE && Boolean(assignment.plan_detail);
}

export function planPaymentDenial(error) {
  const { status, data } = error?.response ?? {};
  if (status !== 402) return null;
  if (data?.code === PLAN_ACCESS.MEMBERSHIP_REQUIRED) {
    return { ...data, access_status: PLAN_ACCESS.MEMBERSHIP_REQUIRED };
  }
  if (data?.code === PLAN_ACCESS.PAYMENT_REQUIRED) {
    const accessStatus = data.access_status === PLAN_ACCESS.PRICE_PENDING
      ? PLAN_ACCESS.PRICE_PENDING
      : PLAN_ACCESS.PAYMENT_REQUIRED;
    return { ...data, access_status: accessStatus };
  }
  return null;
}

export function planLockStage(user) {
  if (!user || user.is_membership_active) return null;
  if (user.membership_status === "scheduled" || user.membership_status === "expired") return null;
  if (user.height_cm == null || user.latest_weight_kg == null) return "measurements";
  return user.plan_ready ? "ready" : "preparing";
}
