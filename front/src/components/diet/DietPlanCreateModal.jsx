import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { createDietPlan } from "../../api/diet.js";
import { DIET_GOALS } from "../../constants/planOptions.js";
import { fullName } from "../../utils/format.js";
import Modal from "../common/Modal.jsx";
import AppliedPlanSuggestion from "../plans/AppliedPlanSuggestion.jsx";

// The two ways to start a plan. The kind can't be changed afterwards (see
// DietPlan.Kind), so the choice is spelled out here rather than hidden
// behind a bare select.
const KIND_OPTIONS = [
  {
    value: "weekly",
    title: "استاندارد — ۷ روز، هر روز ۳ وعده",
    description: "صبحانه، ناهار و شامِ هر ۷ روز هفته از قبل ساخته می‌شود؛ فقط خوراکی‌ها و مقدارشان را اضافه کنید.",
  },
  {
    value: "allowed",
    title: "خالی — فهرست خوراکی‌های مجاز",
    description: "بدون روز و وعده. به‌جای برنامه دقیق، فقط خوراکی‌هایی را که عضو مجاز به مصرفشان است مشخص کنید.",
  },
];

export default function DietPlanCreateModal({ draft: initialDraft, member, initialKind = "weekly", open = true, onClose }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initialDraft ?? null);
  const [newKind, setNewKind] = useState(initialKind);
  const [newName, setNewName] = useState(initialDraft?.name ?? "");
  const [newGoal, setNewGoal] = useState(initialDraft?.goal ?? "");
  const [newDescription, setNewDescription] = useState(initialDraft?.description ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [createError, setCreateError] = useState(null);

  async function handleCreate(e) {
    e.preventDefault();
    if (isSaving) return;
    setCreateError(null);
    if (!newName.trim()) {
      setCreateError("نام برنامه الزامی است.");
      return;
    }
    setIsSaving(true);
    try {
      const created = await createDietPlan({
        name: newName.trim(),
        description: newDescription.trim(),
        goal: newGoal,
        kind: newKind,
        ...(draft && { suggestion: draft.suggestion }),
      });
      navigate(`/diet/${created.id}`);
    } catch (error) {
      setCreateError(error.response?.data?.suggestion
        ? "محتوای پیشنهادی قابل ثبت نیست. پیشنهاد تازه بگیرید یا محتوای پیشنهادی را حذف کنید."
        : "ساخت برنامه با مشکل مواجه شد.");
      setIsSaving(false);
    }
  }

  if (!open) return null;

  return (
    <Modal title="برنامه غذایی جدید" onClose={() => { if (!isSaving) onClose(); }}>
      {member && <p className="muted mb-4 text-sm" dir="auto">{fullName(member)}</p>}
      <form onSubmit={handleCreate} noValidate>
        <fieldset className="field" disabled={isSaving}>
          <legend className="label mb-1.5">نوع برنامه</legend>
          <div className="kind-options">
            {KIND_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`kind-option${newKind === option.value ? " is-selected" : ""}`}
              >
                <input
                  type="radio"
                  name="diet-plan-kind"
                  className="sr-only"
                  value={option.value}
                  checked={newKind === option.value}
                  onChange={() => {
                    setNewKind(option.value);
                    setDraft(null);
                    setCreateError(null);
                  }}
                />
                <span className="kind-option-title">{option.title}</span>
                <span className="kind-option-text">{option.description}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="field">
          <span className="label">نام برنامه</span>
          <input
            className="input"
            dir="auto"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="مثلاً رژیم کاهش وزن ۱۲۰۰ کالری"
            required
          />
        </label>

        <label className="field">
          <span className="label">هدف</span>
          <select className="select" value={newGoal} onChange={(e) => setNewGoal(e.target.value)}>
            <option value="">—</option>
            {DIET_GOALS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="label">توضیحات (اختیاری)</span>
          <textarea
            className="textarea"
            dir="auto"
            rows={3}
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
          />
        </label>

        {draft && (
          <AppliedPlanSuggestion
            draft={draft}
            planType="diet"
            disabled={isSaving}
            onDiscard={() => {
              setDraft(null);
              setCreateError(null);
            }}
          />
        )}

        {createError && (
          <p className="error-text" role="alert">
            {createError}
          </p>
        )}

        <div className="form-actions">
          <button className="btn btn-primary" type="submit" disabled={isSaving}>
            {isSaving ? "در حال ساخت…" : "ساخت و ادامه"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
