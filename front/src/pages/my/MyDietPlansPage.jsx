import { useState } from "react";

import { listMyDietPlans } from "../../api/diet.js";
import AllowedFoodSection from "../../components/diet/AllowedFoodSection.jsx";
import MealSection from "../../components/diet/MealSection.jsx";
import { NutrientTotals } from "../../components/diet/NutrientSummary.jsx";
import PrintButton from "../../components/common/PrintButton.jsx";
import PrintHeader from "../../components/common/PrintHeader.jsx";
import PlanHistoryList from "../../components/plans/PlanHistoryList.jsx";
import {
  AssignmentAccessDetails,
  LockedAssignmentCard,
  MemberPlanNotices,
} from "../../components/plans/PlanAccessNotice.jsx";
import { DIET_GOAL_LABELS } from "../../constants/planOptions.js";
import { getTodayWeekday, WEEKDAY_LABELS } from "../../constants/weekdays.js";
import useMemberPlanAssignments from "../../hooks/useMemberPlanAssignments.js";
import { dayTotals } from "../../utils/nutrition.js";
import { hasPlanContent } from "../../utils/planAccess.js";

/** A weekly plan, today first: the other six days are one tap away (and
 * always on paper — see the print block in index.css). */
function WeeklyPlanView({ plan, today, isWeekVisible, onToggleWeek }) {
  if (!plan.days?.length) return <p className="muted exercise-empty">وعده‌ای ثبت نشده.</p>;

  // Plans built before the 7-day auto-create, or with a day somehow
  // removed, could have no entry for today — collapsing to it would show
  // an empty card, so those fall back to the full week and drop the toggle.
  const hasToday = plan.days.some((d) => d.day_of_week === today);
  const isCollapsed = !isWeekVisible && hasToday;

  return (
    <>
      {hasToday && (
        <div className="diet-week-head no-print">
          <h3 className="section-heading diet-week-title">
            {isCollapsed ? `امروز — ${WEEKDAY_LABELS[today]}` : "برنامه کل هفته"}
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onToggleWeek}
            aria-expanded={!isCollapsed}
          >
            {isCollapsed ? "نمایش کل هفته" : "فقط امروز"}
          </button>
        </div>
      )}
      <div className={`diet-week${isCollapsed ? " is-today-only" : ""}`}>
        {plan.days.map((day) => {
          const { totals, incomplete } = dayTotals(day);
          return (
            <div key={day.id} className={`day-block${day.day_of_week === today ? " is-today" : ""}`}>
              <h3 className="day-block-title">
                {WEEKDAY_LABELS[day.day_of_week]}
                {day.day_of_week === today && <span className="badge badge-accent mr-2">امروز</span>}
              </h3>
              <NutrientTotals label="جمع روز" totals={totals} incomplete={incomplete} variant="readout" />
              {day.meals.length === 0 ? (
                <p className="muted exercise-empty">وعده‌ای ثبت نشده.</p>
              ) : (
                day.meals.map((meal) => <MealSection key={meal.id} meal={meal} readOnly />)
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function MyDietPlansPage() {
  const { assignments, isLoading, error, denial, refresh } = useMemberPlanAssignments(
    listMyDietPlans,
    "بارگذاری برنامه‌های غذایی با مشکل مواجه شد."
  );
  // A diet plan is seven days, but on any given day six of them are noise —
  // the member opening this at breakfast wants today. The other six stay
  // mounted and are hidden in CSS rather than unrendered, so a printed plan
  // is still the full week whatever this is set to (see the print block in
  // index.css); paper is the one place you do want all seven.
  const [isWeekVisible, setIsWeekVisible] = useState(false);

  const today = getTodayWeekday();

  const active = assignments.filter((a) => a.status === "active");
  const history = assignments.filter((a) => a.status !== "active");

  return (
    <div>
      <PrintHeader title="برنامه غذایی" />

      <div className="page-header">
        <div>
          <h1 className="page-title">برنامه غذایی من</h1>
          <p className="page-subtitle">برنامه‌های غذایی که مربی برای شما تنظیم کرده است.</p>
        </div>
        {active.some(hasPlanContent) && <PrintButton />}
      </div>

      {error && <p className="error-text">{error}</p>}
      <MemberPlanNotices assignments={assignments} denial={denial} onRefresh={refresh} />

      {isLoading ? (
        <p className="muted">در حال بارگذاری…</p>
      ) : error || denial ? null : assignments.length === 0 ? (
        <div className="empty-state">
          <p>هنوز برنامه غذایی‌ای برای شما ثبت نشده.</p>
        </div>
      ) : (
        <>
          {active.length === 0 && (
            <div className="empty-state">
              <p>در حال حاضر برنامه غذایی فعالی ندارید.</p>
            </div>
          )}
          {active.map((a) => {
            if (!hasPlanContent(a)) return <LockedAssignmentCard key={a.id} assignment={a} />;
            const plan = a.plan_detail;
            return (
              <div key={a.id} className="card plan-section">
                <div className="plan-card-head">
                  <h2 className="plan-section-title">{plan.name}</h2>
                </div>
                {plan.goal && (
                  <p className="muted plan-section-hint">{DIET_GOAL_LABELS[plan.goal] ?? plan.goal}</p>
                )}
                {plan.description && <p className="plan-description">{plan.description}</p>}
                <AssignmentAccessDetails assignment={a} />

                {plan.kind === "allowed" ? (
                  <>
                    <h3 className="section-heading">خوراکی‌های مجاز</h3>
                    <p className="muted plan-section-hint">
                      برنامه شما وعده و ساعت ثابتی ندارد — از میان این خوراکی‌ها انتخاب کنید.
                    </p>
                    <AllowedFoodSection entries={plan.allowed_foods} readOnly />
                  </>
                ) : (
                  <WeeklyPlanView
                    plan={plan}
                    today={today}
                    isWeekVisible={isWeekVisible}
                    onToggleWeek={() => setIsWeekVisible((v) => !v)}
                  />
                )}
              </div>
            );
          })}

          <PlanHistoryList assignments={history} goalLabels={DIET_GOAL_LABELS} />
        </>
      )}
    </div>
  );
}
