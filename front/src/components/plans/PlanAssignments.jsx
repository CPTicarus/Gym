import { useState } from "react";
import { Link } from "react-router-dom";

import { ASSIGNMENT_STATUSES, ASSIGNMENT_STATUS_LABELS, assignmentBadgeClass } from "../../constants/planOptions.js";
import { useRefreshConfigOnFocus } from "../../hooks/useAppConfig.js";
import { useAuth } from "../../hooks/useAuth.js";
import { formatDate } from "../../utils/format.js";
import { TrashIcon } from "../common/icons.jsx";
import AssignmentPayment from "./AssignmentPayment.jsx";

export function StaffAssignmentRow({
  assignment,
  kind,
  name,
  href,
  canEdit,
  onStatusChange,
  onRemove,
  onChanged,
}) {
  const { role } = useAuth();
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState(null);
  const isPaid = Boolean(assignment.paid_at);
  const canEditStatus = canEdit && !assignment.plan_retired;
  const canRemove = canEdit && (!isPaid || (!assignment.plan_retired && assignment.status !== "completed"));

  async function handleChange(change) {
    setError(null);
    setIsUpdating(true);
    try {
      await change();
    } catch {
      setError("به‌روزرسانی اختصاص با مشکل مواجه شد.");
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <li className="assignment-row">
      <div className="assignment-row-main">
        {href ? (
          <Link to={href} className="assignment-name">{name}</Link>
        ) : (
          <span className="assignment-name">{name}</span>
        )}
        <span className="muted assignment-meta">
          {formatDate(assignment.assigned_at)}
          {assignment.assigned_by ? ` • ${assignment.assigned_by}` : ""}
        </span>
        <AssignmentPayment
          assignment={assignment}
          kind={kind}
          canPrice={canEdit}
          canRecordPayment={role === "admin" || role === "accounting"}
          onChanged={onChanged}
        />
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
      <div className="assignment-row-end">
        {canEditStatus ? (
          <select
            className="select select-sm"
            value={assignment.status}
            onChange={(e) => {
              const status = e.target.value;
              handleChange(() => onStatusChange(assignment, status));
            }}
            aria-label={`وضعیت اختصاص ${name}`}
            disabled={isUpdating}
          >
            {ASSIGNMENT_STATUSES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        ) : (
          <span className={assignmentBadgeClass(assignment.status)}>
            {ASSIGNMENT_STATUS_LABELS[assignment.status] ?? assignment.status}
          </span>
        )}
        {canRemove && (isPaid ? (
          <button type="button" className="btn btn-ghost btn-sm"
            onClick={() => handleChange(() => onRemove(assignment))} disabled={isUpdating}>
            بایگانی
          </button>
        ) : (
          <button type="button" className="icon-btn icon-btn-sm icon-btn-danger"
            onClick={() => handleChange(() => onRemove(assignment))} disabled={isUpdating}
            aria-label={`حذف اختصاص ${name}`}>
            <TrashIcon size={16} />
          </button>
        ))}
      </div>
    </li>
  );
}

export default function PlanAssignments({
  assignments,
  kind,
  onStatusChange,
  onRemove,
  onChanged,
}) {
  useRefreshConfigOnFocus();

  if (!assignments) return <p className="muted exercise-empty">در حال بارگذاری…</p>;
  if (assignments.length === 0) {
    return <p className="muted exercise-empty">این برنامه هنوز به کسی اختصاص داده نشده.</p>;
  }

  return (
    <ul className="assignment-list">
      {assignments.map((assignment) => (
        <StaffAssignmentRow
          key={assignment.id}
          assignment={assignment}
          kind={kind}
          name={assignment.user_full_name}
          href={`/users/${assignment.user}`}
          canEdit
          onStatusChange={onStatusChange}
          onRemove={onRemove}
          onChanged={onChanged}
        />
      ))}
    </ul>
  );
}
