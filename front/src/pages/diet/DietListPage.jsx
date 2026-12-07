import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { listDietPlans } from "../../api/diet.js";
import DietPlanCreateModal from "../../components/diet/DietPlanCreateModal.jsx";
import {
  DIET_GOALS,
  DIET_GOAL_LABELS,
  DIET_PLAN_KINDS,
  DIET_PLAN_KIND_LABELS,
} from "../../constants/planOptions.js";

export default function DietListPage() {
  const [plans, setPlans] = useState([]);
  const [search, setSearch] = useState("");
  const [goal, setGoal] = useState("");
  const [kind, setKind] = useState("");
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
      if (kind) params.kind = kind;
      const data = await listDietPlans(params);
      setPlans(data.results ?? data);
    } catch {
      setError("بارگذاری برنامه‌های غذایی با مشکل مواجه شد.");
    } finally {
      setIsLoading(false);
    }
  }, [search, goal, kind]);

  useEffect(() => {
    const timeout = setTimeout(load, 250);
    return () => clearTimeout(timeout);
  }, [load]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">برنامه‌های غذایی</h1>
          <p className="page-subtitle">ساخت برنامه غذایی و اختصاص آن به اعضا.</p>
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
          {DIET_GOALS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">همه انواع</option>
          {DIET_PLAN_KINDS.map(([value, label]) => (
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
          <p>هنوز برنامه غذایی‌ای ساخته نشده.</p>
          <button className="btn btn-primary btn-sm" onClick={() => setIsCreating(true)}>
            ساخت اولین برنامه
          </button>
        </div>
      ) : (
        <div className="plan-grid">
          {plans.map((p) => (
            <Link key={p.id} to={`/diet/${p.id}`} className="plan-card">
              <div className="plan-card-head">
                <h3 className="plan-card-title">{p.name}</h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.goal && <span className="badge badge-neutral">{DIET_GOAL_LABELS[p.goal] ?? p.goal}</span>}
                <span className="badge badge-neutral">{DIET_PLAN_KIND_LABELS[p.kind] ?? p.kind}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <DietPlanCreateModal open={isCreating} onClose={() => setIsCreating(false)} />
    </div>
  );
}
