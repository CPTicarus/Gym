import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { deleteDietAssignment, listDietAssignments, updateDietAssignment } from "../../api/diet.js";
import { getPlanSuggestionAvailability } from "../../api/planSuggestions.js";
import {
  deleteSupplementAssignment,
  listSupplementAssignments,
  updateSupplementAssignment,
} from "../../api/supplements.js";
import { getUser, updateUser } from "../../api/users.js";
import {
  deleteWorkoutAssignment,
  listWorkoutAssignments,
  updateWorkoutAssignment,
} from "../../api/workouts.js";
import { PencilIcon, TrashIcon } from "../../components/common/icons.jsx";
import JalaliDateInput from "../../components/common/JalaliDateInput.jsx";
import DietPlanCreateModal from "../../components/diet/DietPlanCreateModal.jsx";
import PlanSuggestionModal from "../../components/plans/PlanSuggestionModal.jsx";
import WorkoutPlanCreateModal from "../../components/plans/WorkoutPlanCreateModal.jsx";
import EditUserModal from "../../components/users/EditUserModal.jsx";
import ExtendMembershipButton, { extendedMessage } from "../../components/users/ExtendMembershipButton.jsx";
import MemberTrainerForm from "../../components/users/MemberTrainerForm.jsx";
import {
  ASSIGNMENT_STATUSES,
  assignmentBadgeClass,
} from "../../constants/planOptions.js";
import { DEFAULT_PLAN_SUGGESTION_PROVIDER } from "../../constants/planSuggestionProviders.js";
import MemberBodyPhotos from "../../components/body/MemberBodyPhotos.jsx";
import { ROLE_LABELS } from "../../constants/roles.js";
import { conditionLabel } from "../../constants/healthConditions.js";
import { GENDER_LABELS } from "../../constants/userOptions.js";
import { useAuth } from "../../hooks/useAuth.js";
import { getBmiCategory, getWhrCategory, getWhtrCategory } from "../../utils/bmi.js";
import { formatDate, fullName } from "../../utils/format.js";
import { canManageUser } from "../../utils/permissions.js";

function formatApiError(data) {
  if (typeof data === "string") return data;
  const first = Object.values(data)[0];
  return Array.isArray(first) ? first[0] : String(first);
}

/** One assigned plan row — status dropdown + unassign, shared by both plan types. */
function AssignmentRow({ assignment, planHref, onStatusChange, onRemove, canEdit }) {
  return (
    <li className="assignment-row">
      <div className="assignment-row-main">
        <Link to={planHref} className="assignment-name">
          {assignment.plan_name}
        </Link>
        <span className="muted assignment-meta">
          {formatDate(assignment.assigned_at)}
          {assignment.assigned_by ? ` • ${assignment.assigned_by}` : ""}
        </span>
      </div>
      <div className="assignment-row-end">
        {canEdit ? (
          <select
            className="select select-sm"
            value={assignment.status}
            onChange={(e) => onStatusChange(assignment, e.target.value)}
            aria-label="وضعیت"
          >
            {ASSIGNMENT_STATUSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        ) : (
          <span className={assignmentBadgeClass(assignment.status)}>
            {assignment.status}
          </span>
        )}
        {canEdit && (
          <button
            type="button"
            className="icon-btn icon-btn-sm icon-btn-danger"
            onClick={() => onRemove(assignment)}
            aria-label={`حذف اختصاص ${assignment.plan_name}`}
          >
            <TrashIcon size={16} />
          </button>
        )}
      </div>
    </li>
  );
}

export default function UserDetailPage() {
  const { userId } = useParams();
  const { role, user: currentUser } = useAuth();

  const isAdmin = role === "admin";
  const canEditMembership = isAdmin || role === "accounting";
  const canEditAssignments = isAdmin || role === "trainer";
  const [isEditOpen, setIsEditOpen] = useState(false);

  const [user, setUser] = useState(null);
  const [workoutAssignments, setWorkoutAssignments] = useState([]);
  const [dietAssignments, setDietAssignments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [suggestionProvider, setSuggestionProvider] = useState(null);
  const [suggestionFlow, setSuggestionFlow] = useState(null);
  const isTrainerMemberProfile = role === "trainer" && user?.role === "member" && String(user.id) === userId;

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [supplementAssignments, setSupplementAssignments] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [toast, setToast] = useState(null);
  // Shown inside the membership card rather than in the page-top toast:
  // the button is down there, and so is the person who just pressed it.
  const [extendMessage, setExtendMessage] = useState(null);

  const loadAssignments = useCallback(async () => {
    const [w, d, s] = await Promise.all([
      listWorkoutAssignments({ user: userId }),
      listDietAssignments({ user: userId }),
      listSupplementAssignments({ user: userId }),
    ]);
    setWorkoutAssignments(w.results ?? w);
    setDietAssignments(d.results ?? d);
    setSupplementAssignments(s.results ?? s);
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    setSuggestionProvider(null);
    setSuggestionFlow(null);
    async function init() {
      setIsLoading(true);
      setError(null);
      try {
        const userData = await getUser(userId);
        if (cancelled) return;
        setUser(userData);
        setStartDate(userData.membership_start_date ?? "");
        setEndDate(userData.membership_end_date ?? "");
        await loadAssignments();
      } catch {
        if (!cancelled) setError("بارگذاری اطلاعات کاربر با مشکل مواجه شد.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [userId, loadAssignments]);

  useEffect(() => {
    if (!isTrainerMemberProfile) return;
    const controller = new AbortController();
    getPlanSuggestionAvailability(controller.signal)
      .then(({ configured, provider }) => {
        if (!controller.signal.aborted) {
          setSuggestionProvider(configured ? provider ?? DEFAULT_PLAN_SUGGESTION_PROVIDER : null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSuggestionProvider(null);
      });
    return () => controller.abort();
  }, [isTrainerMemberProfile]);

  function handleExtended(updated) {
    setUser((prev) => ({ ...prev, ...updated }));
    // The date inputs below mirror the saved dates, so they move too.
    setStartDate(updated.membership_start_date ?? "");
    setEndDate(updated.membership_end_date ?? "");
    setSaveError(null);
    setExtendMessage(extendedMessage(updated));
  }

  async function handleSaveMembership(e) {
    e.preventDefault();
    setSaveError(null);
    setToast(null);
    setExtendMessage(null);
    setIsSaving(true);
    try {
      const updated = await updateUser(userId, {
        membership_start_date: startDate || null,
        membership_end_date: endDate || null,
      });
      setUser((prev) => ({ ...prev, ...updated }));
      setToast("وضعیت عضویت بروزرسانی شد.");
    } catch (err) {
      setSaveError(
        err?.response?.data ? formatApiError(err.response.data) : "ذخیره تغییرات با مشکل مواجه شد."
      );
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) return <p className="muted">در حال بارگذاری…</p>;
  if (error && !user) return <p className="error-text">{error}</p>;
  if (!user) return null;

  const name = fullName(user);
  const canSuggest = isTrainerMemberProfile && suggestionProvider !== null;
  const planFlow = canSuggest && suggestionFlow?.memberId === user.id ? suggestionFlow : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <Link to="/dashboard" className="muted back-link">
            ← بازگشت به داشبورد
          </Link>
          <h1 className="page-title">{name}</h1>
          <p className="page-subtitle ltr">{user.username}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="badge badge-role">{ROLE_LABELS[user.role] ?? user.role}</span>
          {canManageUser(currentUser, user) && (
            <button className="btn btn-ghost btn-sm" onClick={() => setIsEditOpen(true)}>
              <PencilIcon size={15} />
              <span>ویرایش</span>
            </button>
          )}
        </div>
      </div>

      {canSuggest && (
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setSuggestionFlow({ memberId: user.id, planType: "workout" })}
          >
            پیشنهاد برنامه تمرینی
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setSuggestionFlow({ memberId: user.id, planType: "diet" })}
          >
            پیشنهاد برنامه غذایی
          </button>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}
      {toast && <p className="success-text">{toast}</p>}

      {isAdmin && user.role === "member" && (
        <MemberTrainerForm
          key={user.id}
          member={user}
          onSaved={(updated) => setUser((prev) => (prev?.id === updated.id ? { ...prev, ...updated } : prev))}
        />
      )}

      {/* Profile summary — read-only here; people edit their own via Settings */}
      <section className="card plan-section">
        <h2 className="plan-section-title">اطلاعات کاربر</h2>
        <dl className="detail-grid">
          <div className="detail-item">
            <dt className="label">کد ملی</dt>
            <dd className="detail-value ltr">{user.national_id || "—"}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">ایمیل</dt>
            <dd className="detail-value ltr">{user.email || "—"}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">شماره تماس</dt>
            <dd className="detail-value ltr">{user.phone_number || "—"}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">جنسیت</dt>
            <dd className="detail-value">{GENDER_LABELS[user.gender] ?? "—"}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">تاریخ تولد</dt>
            <dd className="detail-value ltr">{formatDate(user.date_of_birth)}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">تاریخ عضویت</dt>
            <dd className="detail-value ltr">{formatDate(user.created_at)}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">قد</dt>
            <dd className="detail-value ltr">{user.height_cm ? `${user.height_cm} cm` : "—"}</dd>
          </div>
          <div className="detail-item">
            <dt className="label">آخرین وزن ثبت‌شده</dt>
            <dd className="detail-value ltr">{user.latest_weight_kg ? `${user.latest_weight_kg} kg` : "—"}</dd>
          </div>
          {user.bmi != null && (
            <div className="detail-item">
              <dt className="label">BMI</dt>
              <dd className="detail-value">
                {user.bmi}
                {getBmiCategory(user.bmi) && (
                  <span className={`badge badge-${getBmiCategory(user.bmi).variant} mr-2`}>
                    {getBmiCategory(user.bmi).label}
                  </span>
                )}
              </dd>
            </div>
          )}
          <div className="detail-item">
            <dt className="label">دور کمر</dt>
            <dd className="detail-value ltr">
              {user.latest_waist_cm ? `${user.latest_waist_cm} cm` : "—"}
            </dd>
          </div>
          <div className="detail-item">
            <dt className="label">دور باسن</dt>
            <dd className="detail-value ltr">
              {user.latest_hips_cm ? `${user.latest_hips_cm} cm` : "—"}
            </dd>
          </div>
          <div className="detail-item">
            <dt className="label">دور سینه</dt>
            <dd className="detail-value ltr">
              {user.latest_chest_cm ? `${user.latest_chest_cm} cm` : "—"}
            </dd>
          </div>
          <div className="detail-item">
            <dt className="label">دور بازو</dt>
            <dd className="detail-value ltr">
              {user.latest_arm_cm ? `${user.latest_arm_cm} cm` : "—"}
            </dd>
          </div>
          <div className="detail-item">
            <dt className="label">دور ران</dt>
            <dd className="detail-value ltr">
              {user.latest_thigh_cm ? `${user.latest_thigh_cm} cm` : "—"}
            </dd>
          </div>
          {user.whr != null && (
            <div className="detail-item">
              <dt className="label">نسبت کمر به باسن (WHR)</dt>
              <dd className="detail-value">
                {user.whr}
                {getWhrCategory(user.whr, user.gender) && (
                  <span
                    className={`badge badge-${getWhrCategory(user.whr, user.gender).variant} mr-2`}
                  >
                    {getWhrCategory(user.whr, user.gender).label}
                  </span>
                )}
              </dd>
            </div>
          )}
          {user.whtr != null && (
            <div className="detail-item">
              <dt className="label">نسبت کمر به قد (WHtR)</dt>
              <dd className="detail-value">
                {user.whtr}
                {getWhtrCategory(user.whtr) && (
                  <span className={`badge badge-${getWhtrCategory(user.whtr).variant} mr-2`}>
                    {getWhtrCategory(user.whtr).label}
                  </span>
                )}
              </dd>
            </div>
          )}
        </dl>
      </section>

      {/* The thing a trainer has to see before writing a programme. Only
          rendered when there is something to say — an empty "no conditions"
          panel on every profile would train people to stop reading it. */}
      {user.health_conditions?.length > 0 && (
        <section className="card plan-section">
          <h2 className="plan-section-title">مشکلات پزشکی</h2>
          <p className="muted plan-section-hint">
            این موارد را خود عضو ثبت کرده است — هنگام نوشتن برنامه در نظر بگیرید.
          </p>
          <ul className="exercise-list">
            {user.health_conditions.map((condition) => (
              <li key={condition.id} className="exercise-row">
                <div className="exercise-row-main">
                  <span className="exercise-name">{conditionLabel(condition)}</span>
                  {condition.notes && (
                    <span className="muted exercise-detail">{condition.notes}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Front/side/back, for judging form before writing a programme.
          Trainers and admins only — the endpoint 403s for accounting, and
          the component renders nothing when there are no photos. */}
      {user.role === "member" && (isAdmin || role === "trainer") && (
        <MemberBodyPhotos userId={user.id} />
      )}

      {/* Membership window — the piece that previously only existed in Django admin */}
      {user.role === "member" && (
        <section className="card plan-section">
          <div className="plan-card-head">
            <h2 className="plan-section-title">وضعیت عضویت</h2>
            <span className={`badge ${user.is_membership_active ? "badge-success badge-live" : "badge-danger"}`}>
              {user.is_membership_active ? "فعال" : "غیرفعال"}
            </span>
          </div>

          {/* Self sign-up gyms only (User.plans_locked): the member can't
              open any plan until a payment is recorded here. */}
          {user.plans_locked && (
            <p className="muted plan-section-hint">
              این عضو تا ثبت پرداخت، برنامه‌هایش را نمی‌بیند.
              {canEditMembership && " بعد از دریافت پرداخت، عضویت را تمدید کنید تا باز شوند."}
            </p>
          )}

          {canEditMembership && (
            <div className="membership-extend">
              <ExtendMembershipButton member={user} onExtended={handleExtended} onError={setSaveError} />
              <span className="muted text-xs">تمدید سریع بعد از پرداخت — یا تاریخ‌ها را دستی تنظیم کنید.</span>
            </div>
          )}
          {extendMessage && <p className="success-text">{extendMessage}</p>}

          {canEditMembership ? (
            <form onSubmit={handleSaveMembership}>
              <div className="field-row">
                <label className="field">
                  <span className="label">تاریخ شروع</span>
                  <JalaliDateInput value={startDate} onChange={setStartDate} />
                </label>
                <label className="field">
                  <span className="label">معتبر تا</span>
                  <JalaliDateInput value={endDate} onChange={setEndDate} />
                </label>
              </div>

              {saveError && (
                <p className="error-text" role="alert">
                  {saveError}
                </p>
              )}

              <div className="form-actions">
                <button className="btn btn-primary" type="submit" disabled={isSaving}>
                  {isSaving ? "در حال ذخیره…" : "ذخیره"}
                </button>
              </div>
            </form>
          ) : (
            <dl className="detail-grid">
              <div className="detail-item">
                <dt className="label">تاریخ شروع</dt>
                <dd className="detail-value ltr">{formatDate(user.membership_start_date)}</dd>
              </div>
              <div className="detail-item">
                <dt className="label">معتبر تا</dt>
                <dd className="detail-value ltr">{formatDate(user.membership_end_date)}</dd>
              </div>
            </dl>
          )}
        </section>
      )}

      {/* Assigned plans — answers "what is this person actually doing?" */}
      <section className="card plan-section">
        <h2 className="plan-section-title">برنامه‌های تمرینی</h2>
        {workoutAssignments.length === 0 ? (
          <p className="muted exercise-empty">برنامه تمرینی‌ای اختصاص داده نشده.</p>
        ) : (
          <ul className="assignment-list">
            {workoutAssignments.map((a) => (
              <AssignmentRow
                key={a.id}
                assignment={a}
                planHref={`/plans/${a.plan}`}
                canEdit={canEditAssignments}
                onStatusChange={async (assignment, status) => {
                  await updateWorkoutAssignment(assignment.id, { status });
                  await loadAssignments();
                }}
                onRemove={async (assignment) => {
                  await deleteWorkoutAssignment(assignment.id);
                  await loadAssignments();
                }}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="card plan-section">
        <h2 className="plan-section-title">برنامه‌های غذایی</h2>
        {dietAssignments.length === 0 ? (
          <p className="muted exercise-empty">برنامه غذایی‌ای اختصاص داده نشده.</p>
        ) : (
          <ul className="assignment-list">
            {dietAssignments.map((a) => (
              <AssignmentRow
                key={a.id}
                assignment={a}
                planHref={`/diet/${a.plan}`}
                canEdit={canEditAssignments}
                onStatusChange={async (assignment, status) => {
                  await updateDietAssignment(assignment.id, { status });
                  await loadAssignments();
                }}
                onRemove={async (assignment) => {
                  await deleteDietAssignment(assignment.id);
                  await loadAssignments();
                }}
              />
            ))}
          </ul>
        )}
      </section>

      {/* Only rendered when there is one. Most members are on no protocol,
          and an empty "no supplements" panel on every profile would be
          noise rather than information. */}
      {supplementAssignments.length > 0 && (
        <section className="card plan-section">
          <h2 className="plan-section-title">مکمل‌ها</h2>
          <ul className="assignment-list">
            {supplementAssignments.map((a) => (
              <AssignmentRow
                key={a.id}
                assignment={a}
                planHref={`/supplements/${a.plan}`}
                canEdit={canEditAssignments}
                onStatusChange={async (assignment, status) => {
                  await updateSupplementAssignment(assignment.id, { status });
                  await loadAssignments();
                }}
                onRemove={async (assignment) => {
                  await deleteSupplementAssignment(assignment.id);
                  await loadAssignments();
                }}
              />
            ))}
          </ul>
        </section>
      )}

      {planFlow && !planFlow.draft && (
        <PlanSuggestionModal
          member={user}
          planType={planFlow.planType}
          provider={suggestionProvider}
          onClose={() => setSuggestionFlow(null)}
          onUseSuggestion={(draft, dietKind) => setSuggestionFlow({ ...planFlow, draft, dietKind })}
        />
      )}
      {planFlow?.draft && (planFlow.planType === "workout" ? (
        <WorkoutPlanCreateModal draft={planFlow.draft} member={user} onClose={() => setSuggestionFlow(null)} />
      ) : (
        <DietPlanCreateModal
          draft={planFlow.draft}
          member={user}
          initialKind={planFlow.dietKind}
          onClose={() => setSuggestionFlow(null)}
        />
      ))}

      {isEditOpen && (
        <EditUserModal
          user={user}
          canEditRole={isAdmin}
          onClose={() => setIsEditOpen(false)}
          // Merge, don't replace: accounting's response comes from the
          // narrower MemberEditSerializer and omits derived fields (bmi,
          // latest weight, created_at) this page still displays.
          onSaved={(updated) => setUser((prev) => ({ ...prev, ...updated }))}
        />
      )}
    </div>
  );
}
