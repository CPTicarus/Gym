import { useState } from "react";

import { ASSIGNMENT_STATUS_LABELS, assignmentBadgeClass } from "../../constants/planOptions.js";
import { formatDate } from "../../utils/format.js";
import { hasPlanContent } from "../../utils/planAccess.js";
import { AssignmentAccessDetails } from "./PlanAccessNotice.jsx";

/**
 * A member's own paused/completed plan assignments — collapsed by default
 * so the landing view stays focused on whichever plan is currently active.
 * Read-only: members don't get to change assignment status, only staff do.
 */
export default function PlanHistoryList({ assignments, goalLabels }) {
  const [isOpen, setIsOpen] = useState(false);

  if (assignments.length === 0) return null;

  return (
    // no-print: what a member carries to the gym is the plan they're on
    // now. Past plans are collapsed here anyway, so printing them would
    // yield a lone toggle button and nothing else.
    <section className="card plan-section no-print">
      <button
        type="button"
        className="plan-history-toggle"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
      >
        <span>تاریخچه برنامه‌ها ({assignments.length})</span>
        <span aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
      </button>

      {isOpen && (
        <ul className="assignment-list">
          {assignments.map((a) => {
            const plan = a.plan_detail;
            const goal = hasPlanContent(a)
              ? (goalLabels[plan.goal] ?? plan.goal) || "بدون هدف مشخص"
              : null;
            return (
              <li key={a.id} className="assignment-row">
                <div className="assignment-row-main">
                  <span className="assignment-name">{plan?.name || "برنامه واگذارشده"}</span>
                  <span className="muted assignment-meta">
                    {goal && <>{goal} • </>}{formatDate(a.assigned_at)}
                  </span>
                  <AssignmentAccessDetails assignment={a} />
                </div>
                <span className={assignmentBadgeClass(a.status)}>
                  {ASSIGNMENT_STATUS_LABELS[a.status] ?? a.status}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
