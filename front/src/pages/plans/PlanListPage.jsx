import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { listWorkoutPlans } from "../../api/workouts.js";
import WorkoutPlanCreateModal from "../../components/plans/WorkoutPlanCreateModal.jsx";
import { WORKOUT_GOALS, WORKOUT_GOAL_LABELS } from "../../constants/planOptions.js";

export default function PlanListPage() {
  const [plans, setPlans] = useState([]);
  const [search, setSearch] = useState("");
  const [goal, setGoal] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const [isCreating, setIsCreating] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = {};
      if (search) params.search = search;
      if (goal) params.goal = goal;
      const data = await listWorkoutPlans(params);
      setPlans(data.results ?? data);
    } catch {
      setError("بارگذاری برنامه‌ها با مشکل مواجه شد. کمی بعد دوباره امتحان کنید.");
    } finally {
      setIsLoading(false);
    }
  }, [search, goal]);

  useEffect(() => {
    const timeout = setTimeout(load, 250);
    return () => clearTimeout(timeout);
  }, [load]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">برنامه‌های تمرینی</h1>
          <p className="page-subtitle">ساخت برنامه و اختصاص آن به اعضا.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setIsCreating(true)}>
          + برنامه جدید
        </button>
      </div>

      <div className="filter-bar">
        <input
          className="input"
          type="search"
          dir="auto"
          placeholder="جستجوی برنامه…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={goal} onChange={(e) => setGoal(e.target.value)}>
          <option value="">همه هدف‌ها</option>
          {WORKOUT_GOALS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="error-text">{error}</p>}

      {isLoading ? (
        <p className="muted">در حال بارگذاری…</p>
      ) : plans.length === 0 ? (
        <div className="empty-state">
          <p>هنوز برنامه‌ای ساخته نشده.</p>
          <button className="btn btn-primary btn-sm" onClick={() => setIsCreating(true)}>
            ساخت اولین برنامه
          </button>
        </div>
      ) : (
        <div className="plan-grid">
          {plans.map((p) => (
            <Link key={p.id} to={`/plans/${p.id}`} className="plan-card">
              <div className="plan-card-head">
                <h3 className="plan-card-title">{p.name}</h3>
                {p.is_template && <span className="badge badge-accent">الگو</span>}
              </div>
              {p.goal && <span className="badge badge-neutral">{WORKOUT_GOAL_LABELS[p.goal] ?? p.goal}</span>}
              {(p.min_bmi != null || p.max_bmi != null) && (
                <span className="badge badge-neutral">
                  BMI: {p.min_bmi ?? "—"}–{p.max_bmi ?? "—"}
                </span>
              )}
            </Link>
          ))}
        </div>
      )}

      <WorkoutPlanCreateModal open={isCreating} onClose={() => setIsCreating(false)} />
    </div>
  );
}
