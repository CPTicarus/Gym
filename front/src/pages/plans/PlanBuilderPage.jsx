import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { fetchAllAssignmentPages } from "../../api/planAssignments.js";

import { fetchAllMoves } from "../../api/moves.js";
import {
  addDailyExercise,
  addDayExercise,
  addSuperset,
  addWarmupExercise,
  addWorkoutDay,
  assignWorkoutPlan,
  deleteDailyExercise,
  deleteDayExercise,
  deleteSuperset,
  deleteWarmupExercise,
  deleteWorkoutAssignment,
  deleteWorkoutDay,
  deleteWorkoutPlan,
  duplicateWorkoutPlan,
  getWorkoutPlan,
  listWorkoutAssignments,
  updateDailyExercise,
  updateDayExercise,
  updateSuperset,
  updateWarmupExercise,
  updateWorkoutAssignment,
  updateWorkoutPlan,
} from "../../api/workouts.js";
import { PencilIcon, TrashIcon } from "../../components/common/icons.jsx";
import AssignMemberModal from "../../components/plans/AssignMemberModal.jsx";
import DuplicatePlanButton from "../../components/plans/DuplicatePlanButton.jsx";
import EditPlanInfoModal from "../../components/plans/EditPlanInfoModal.jsx";
import ExerciseSection from "../../components/plans/ExerciseSection.jsx";
import PlanAssignments from "../../components/plans/PlanAssignments.jsx";
import { WORKOUT_GOAL_LABELS, WORKOUT_GOALS } from "../../constants/planOptions.js";
import { formatBmiWarning } from "../../utils/bmi.js";
import { nextOrder } from "../../utils/ordering.js";

export default function PlanBuilderPage() {
  const { planId } = useParams();
  const navigate = useNavigate();

  const [plan, setPlan] = useState(null);
  const [moves, setMoves] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [newDayName, setNewDayName] = useState("");
  const [isAddingDay, setIsAddingDay] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState(null);
  const [bmiWarning, setBmiWarning] = useState(null);
  const [assignments, setAssignments] = useState(null);

  // Nested writes (add/remove an exercise) change data several levels deep,
  // so we refetch the whole plan afterwards rather than trying to splice
  // the response into local state — simpler and can't drift out of sync.
  const reload = useCallback(async () => {
    const data = await getWorkoutPlan(planId);
    setPlan(data);
  }, [planId]);

  const loadAssignments = useCallback(async () => {
    setAssignments(await fetchAllAssignmentPages(listWorkoutAssignments, { plan: planId }));
  }, [planId]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      setIsLoading(true);
      setError(null);
      try {
        const [planData, movesData] = await Promise.all([getWorkoutPlan(planId), fetchAllMoves()]);
        if (cancelled) return;
        setPlan(planData);
        setMoves(movesData);
        await loadAssignments();
      } catch {
        if (!cancelled) setError("بارگذاری برنامه با مشکل مواجه شد.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [planId, loadAssignments]);

  async function handleAddDay(e) {
    e.preventDefault();
    if (!newDayName.trim()) return;
    setIsAddingDay(true);
    try {
      await addWorkoutDay(planId, { name: newDayName.trim(), order: nextOrder(plan.days) });
      setNewDayName("");
      await reload();
    } catch {
      setError("افزودن روز با مشکل مواجه شد.");
    } finally {
      setIsAddingDay(false);
    }
  }

  async function handleDeleteDay(day) {
    try {
      await deleteWorkoutDay(planId, day.id);
      await reload();
    } catch {
      setError("حذف روز با مشکل مواجه شد.");
    }
  }

  async function handleAssign(userId, quote) {
    const result = await assignWorkoutPlan(planId, userId, quote);
    setToast(
      result.previous_plan_archived
        ? `برنامه اختصاص داده شد؛ برنامه قبلی این عضو («${result.previous_plan_archived}») به‌عنوان آرشیو ثبت شد.`
        : "برنامه با موفقیت اختصاص داده شد."
    );
    setBmiWarning(formatBmiWarning(result.bmi_warning));
    await loadAssignments().catch(() => setError("اختصاص ثبت شد، اما تازه‌سازی فهرست اختصاص‌ها با مشکل مواجه شد."));
  }

  async function handleDeletePlan() {
    const warning = `برنامه «${plan.name}» از فهرست برنامه‌ها برداشته شود؟ اختصاص‌های موجود به بایگانی منتقل می‌شوند و سابقه پرداخت باقی می‌ماند.`;
    if (!window.confirm(warning)) return;
    setIsDeleting(true);
    try {
      await deleteWorkoutPlan(planId);
      navigate("/plans");
    } catch {
      setError("حذف برنامه با مشکل مواجه شد.");
      setIsDeleting(false);
    }
  }

  if (isLoading) return <p className="muted">در حال بارگذاری…</p>;
  if (error && !plan) return <p className="error-text">{error}</p>;
  if (!plan) return null;

  return (
    <div>
      <div className="page-header">
        <div>
          <Link to="/plans" className="muted back-link">
            ← بازگشت به برنامه‌ها
          </Link>
          <div className="editable-title">
            <h1 className="page-title">{plan.name}</h1>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => setIsEditOpen(true)}
              aria-label="ویرایش برنامه"
            >
              <PencilIcon size={16} />
            </button>
          </div>
          <p className="page-subtitle">
            {plan.goal ? WORKOUT_GOAL_LABELS[plan.goal] ?? plan.goal : "بدون هدف مشخص"}
            {plan.is_template ? " • الگو" : ""}
          </p>
          {(plan.min_bmi != null || plan.max_bmi != null) && (
            <span className="badge badge-neutral">
              محدوده ایمن BMI: {plan.min_bmi ?? "—"} تا {plan.max_bmi ?? "—"}
            </span>
          )}
          {plan.description && <p className="plan-description">{plan.description}</p>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <DuplicatePlanButton
            planName={plan.name}
            onDuplicate={async (name) => {
              const copy = await duplicateWorkoutPlan(planId, name);
              // Straight into the copy — the whole point is to change one
              // thing and assign it, not to admire a new row in a list.
              navigate(`/plans/${copy.id}`);
            }}
          />
          <button className="btn btn-primary" onClick={() => setIsAssignOpen(true)}>
            اختصاص به عضو
          </button>
          <button className="btn btn-danger" onClick={handleDeletePlan} disabled={isDeleting}>
            {isDeleting ? "در حال حذف…" : "حذف برنامه"}
          </button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {toast && <p className="success-text">{toast}</p>}
      {bmiWarning && <p className="error-text">{bmiWarning}</p>}

      {/* Section 1 — warmup */}
      <section className="card plan-section">
        <h2 className="plan-section-title">۱ — گرم کردن</h2>
        <ExerciseSection
          exercises={plan.warmup_exercises}
          moves={moves}
          emptyText="هنوز حرکتی برای گرم کردن اضافه نشده."
          onAdd={async (payload) => {
            await addWarmupExercise(planId, payload);
            await reload();
          }}
          onUpdate={async (ex, payload) => {
            await updateWarmupExercise(planId, ex.id, payload);
            await reload();
          }}
          onDelete={async (ex) => {
            await deleteWarmupExercise(planId, ex.id);
            await reload();
          }}
        />
      </section>

      {/* Section 2 — days */}
      <section className="card plan-section">
        <h2 className="plan-section-title">۲ — روزهای تمرین</h2>
        <p className="muted plan-section-hint">
          برای چند حرکتی که پشت سر هم و بدون استراحت انجام می‌شوند، «+ سوپرست» را بزنید.
        </p>

        {plan.days.length === 0 && <p className="muted exercise-empty">هنوز روزی تعریف نشده.</p>}

        {plan.days.map((day) => (
          <div key={day.id} className="day-block">
            <div className="day-block-head">
              <h3 className="day-block-title">{day.name}</h3>
              <button
                type="button"
                className="icon-btn icon-btn-sm icon-btn-danger"
                onClick={() => handleDeleteDay(day)}
                aria-label={`حذف ${day.name}`}
              >
                <TrashIcon size={16} />
              </button>
            </div>
            <ExerciseSection
              exercises={day.exercises}
              supersets={day.supersets}
              moves={moves}
              withRest
              emptyText="هنوز حرکتی برای این روز اضافه نشده."
              onAdd={async (payload) => {
                await addDayExercise(planId, day.id, payload);
                await reload();
              }}
              onUpdate={async (ex, payload) => {
                await updateDayExercise(planId, day.id, ex.id, payload);
                await reload();
              }}
              onDelete={async (ex) => {
                await deleteDayExercise(planId, day.id, ex.id);
                await reload();
              }}
              onAddSuperset={async (payload) => {
                await addSuperset(planId, day.id, payload);
                await reload();
              }}
              onUpdateSuperset={async (superset, payload) => {
                await updateSuperset(planId, day.id, superset.id, payload);
                await reload();
              }}
              onDeleteSuperset={async (superset) => {
                await deleteSuperset(planId, day.id, superset.id);
                await reload();
              }}
            />
          </div>
        ))}

        <form className="add-day-form" onSubmit={handleAddDay}>
          <input
            className="input"
            dir="auto"
            placeholder="نام روز — مثلاً روز ۱ یا سینه و جلوبازو"
            aria-label="نام روز جدید"
            value={newDayName}
            onChange={(e) => setNewDayName(e.target.value)}
          />
          <button className="btn btn-secondary btn-sm" type="submit" disabled={isAddingDay}>
            {isAddingDay ? "…" : "+ افزودن روز"}
          </button>
        </form>
      </section>

      {/* Section 3 — daily items */}
      <section className="card plan-section">
        <h2 className="plan-section-title">۳ — سرد کردن</h2>
        <p className="muted plan-section-hint">حرکاتی که هر روز و مستقل از روز تمرین انجام می‌شوند.</p>
        <ExerciseSection
          exercises={plan.daily_exercises}
          moves={moves}
          emptyText="هنوز حرکت روزانه‌ای اضافه نشده."
          onAdd={async (payload) => {
            await addDailyExercise(planId, payload);
            await reload();
          }}
          onUpdate={async (ex, payload) => {
            await updateDailyExercise(planId, ex.id, payload);
            await reload();
          }}
          onDelete={async (ex) => {
            await deleteDailyExercise(planId, ex.id);
            await reload();
          }}
        />
      </section>

      {/* Who currently has this plan */}
      <section className="card plan-section">
        <h2 className="plan-section-title">اختصاص داده شده به</h2>
        <PlanAssignments
          assignments={assignments}
          kind="workout"
          onChanged={(updated) => setAssignments((current) =>
            current.map((assignment) => assignment.id === updated.id ? { ...assignment, ...updated } : assignment)
          )}
          onStatusChange={async (a, status) => {
            await updateWorkoutAssignment(a.id, { status });
            await loadAssignments();
          }}
          onRemove={async (a) => {
            await deleteWorkoutAssignment(a.id);
            await loadAssignments();
          }}
        />
      </section>

      {isAssignOpen && (
        <AssignMemberModal
          planName={plan.name}
          minBmi={plan.min_bmi}
          maxBmi={plan.max_bmi}
          onAssign={handleAssign}
          onClose={() => setIsAssignOpen(false)}
        />
      )}

      {isEditOpen && (
        <EditPlanInfoModal
          plan={plan}
          goalOptions={WORKOUT_GOALS}
          showBmiRange
          onSave={async (payload) => {
            await updateWorkoutPlan(planId, payload);
            await reload();
          }}
          onClose={() => setIsEditOpen(false)}
        />
      )}
    </div>
  );
}
