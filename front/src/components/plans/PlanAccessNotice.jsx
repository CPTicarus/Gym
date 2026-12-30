import { Link } from "react-router-dom";

import { useAuth } from "../../hooks/useAuth.js";
import { formatDate } from "../../utils/format.js";
import { PLAN_ACCESS, hasPlanContent } from "../../utils/planAccess.js";
import { formatPlanPrice } from "../../utils/planPrice.js";

const ACCESS_LABELS = {
  [PLAN_ACCESS.MEMBERSHIP_REQUIRED]: "عضویت فعال لازم است",
  [PLAN_ACCESS.PAYMENT_REQUIRED]: "در انتظار پرداخت هزینه برنامه",
  [PLAN_ACCESS.PRICE_PENDING]: "در انتظار تعیین قیمت",
};

const ACCESS_GUIDANCE = {
  [PLAN_ACCESS.MEMBERSHIP_REQUIRED]: "برای پرداخت یا تمدید عضویت با پذیرش باشگاه هماهنگ کنید.",
  [PLAN_ACCESS.PAYMENT_REQUIRED]: "برای پرداخت هزینه این برنامه با پذیرش باشگاه هماهنگ کنید.",
  [PLAN_ACCESS.PRICE_PENDING]: "هزینه این برنامه را مربی یا مدیریت باشگاه تعیین می‌کند.",
};

export function AssignmentAccessDetails({ assignment, showGuidance = false }) {
  const { access_status: accessStatus, price_amount: amount, price_currency: currency } = assignment;
  const label = ACCESS_LABELS[accessStatus];
  const price = formatPlanPrice(amount, currency);
  if (!label && !price) return null;

  return (
    <div className="muted assignment-meta flex flex-col items-start gap-1">
      {label && <span className="badge badge-neutral">{label}</span>}
      {price && <span>هزینه برنامه <bdi dir="ltr">{price}</bdi></span>}
      {showGuidance && ACCESS_GUIDANCE[accessStatus] && <p>{ACCESS_GUIDANCE[accessStatus]}</p>}
    </div>
  );
}

export function LockedAssignmentCard({ assignment, fallbackTitle = "برنامه واگذارشده" }) {
  return (
    <section className="card plan-section no-print">
      <h2 className="plan-section-title">{assignment.plan_detail?.name || fallbackTitle}</h2>
      <AssignmentAccessDetails assignment={assignment} showGuidance />
    </section>
  );
}

export function RefreshPlanAccessButton({ onRefresh }) {
  return (
    <button type="button" className="btn btn-ghost btn-sm no-print" onClick={onRefresh}>
      به‌روزرسانی وضعیت دسترسی
    </button>
  );
}

export function MemberPlanNotices({ assignments, denial, onRefresh }) {
  const { user, refreshProfile } = useAuth();
  const membershipRequired = denial?.access_status === PLAN_ACCESS.MEMBERSHIP_REQUIRED
    || assignments.some((assignment) => assignment.access_status === PLAN_ACCESS.MEMBERSHIP_REQUIRED)
    || (assignments.length === 0 && user?.is_membership_active === false);
  const hasLockedAssignments = assignments.some((assignment) => !hasPlanContent(assignment));

  if (!membershipRequired && !hasLockedAssignments) return null;

  function refresh() {
    void refreshProfile({ reusePending: true }).catch(() => {});
    void onRefresh();
  }

  return (
    <div className="notice no-print">
      {membershipRequired && (
        <>
          <p className="notice-title">برای مشاهده محتوای برنامه‌ها عضویت فعال لازم است.</p>
          {user?.membership_status === "scheduled" && (
            <p>عضویت شما از {formatDate(user.membership_start_date)} فعال می‌شود.</p>
          )}
          {user?.membership_status === "expired" && (
            <p>عضویت شما در {formatDate(user.membership_end_date)} به پایان رسید.</p>
          )}
          <p>برای پرداخت یا تمدید با پذیرش باشگاه هماهنگ کنید.</p>
          <Link to="/settings" className="btn btn-ghost btn-sm">وضعیت عضویت</Link>
        </>
      )}
      <RefreshPlanAccessButton onRefresh={refresh} />
    </div>
  );
}
