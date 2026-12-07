import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { createWorkoutPlan } from "../../api/workouts.js";
import { WORKOUT_GOALS } from "../../constants/planOptions.js";
import { fullName } from "../../utils/format.js";
import Modal from "../common/Modal.jsx";
import AppliedPlanSuggestion from "./AppliedPlanSuggestion.jsx";

export default function WorkoutPlanCreateModal({ draft: initialDraft, member, open = true, onClose }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initialDraft ?? null);
  const [newName, setNewName] = useState(initialDraft?.name ?? "");
  const [newGoal, setNewGoal] = useState(initialDraft?.goal ?? "");
  const [newDescription, setNewDescription] = useState(initialDraft?.description ?? "");
  const [isTemplate, setIsTemplate] = useState(false);
  const [newMinBmi, setNewMinBmi] = useState("");
  const [newMaxBmi, setNewMaxBmi] = useState("");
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
    if (newMinBmi !== "" && newMaxBmi !== "" && Number(newMinBmi) > Number(newMaxBmi)) {
      setCreateError("حداقل BMI نمی‌تواند بیشتر از حداکثر باشد.");
      return;
    }
    setIsSaving(true);
    try {
      const created = await createWorkoutPlan({
        name: newName.trim(),
        description: newDescription.trim(),
        goal: newGoal,
        is_template: isTemplate,
        min_bmi: newMinBmi === "" ? null : Number(newMinBmi),
        max_bmi: newMaxBmi === "" ? null : Number(newMaxBmi),
        ...(draft && { suggestion: draft.suggestion }),
      });
      navigate(`/plans/${created.id}`); // straight into the builder
    } catch (error) {
      setCreateError(error.response?.data?.suggestion
        ? "محتوای پیشنهادی قابل ثبت نیست. پیشنهاد تازه بگیرید یا محتوای پیشنهادی را حذف کنید."
        : "ساخت برنامه با مشکل مواجه شد.");
      setIsSaving(false);
    }
  }

  if (!open) return null;

  return (
    <Modal title="برنامه تمرینی جدید" onClose={() => { if (!isSaving) onClose(); }}>
      {member && <p className="muted mb-4 text-sm" dir="auto">{fullName(member)}</p>}
      <form onSubmit={handleCreate} noValidate>
        <label className="field">
          <span className="label">نام برنامه</span>
          <input
            className="input"
            dir="auto"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="مثلاً برنامه ۳ روزه مبتدی"
            required
          />
        </label>

        <label className="field">
          <span className="label">هدف</span>
          <select className="select" value={newGoal} onChange={(e) => setNewGoal(e.target.value)}>
            <option value="">—</option>
            {WORKOUT_GOALS.map(([value, label]) => (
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
            planType="workout"
            disabled={isSaving}
            onDiscard={() => {
              setDraft(null);
              setCreateError(null);
            }}
          />
        )}

        <div className="field">
          <span className="label">نوع برنامه</span>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="plan-scope"
              checked={!isTemplate}
              onChange={() => setIsTemplate(false)}
            />
            <span>یک‌باره — برای یک عضو خاص</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="plan-scope"
              checked={isTemplate}
              onChange={() => setIsTemplate(true)}
            />
            <span>الگو — قابل استفاده و اختصاص به چند عضو</span>
          </label>
        </div>

        <div className="field">
          <span className="label">محدوده ایمن BMI (اختیاری)</span>
          <p className="muted plan-section-hint">
            هنگام اختصاص این برنامه، اگر BMI عضو خارج از این محدوده باشد هشدار داده می‌شود.
          </p>
          <div className="field-row">
            <label className="field">
              <span className="label">حداقل</span>
              <input
                className="input"
                dir="ltr"
                type="number"
                step="0.1"
                min="0"
                value={newMinBmi}
                onChange={(e) => setNewMinBmi(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">حداکثر</span>
              <input
                className="input"
                dir="ltr"
                type="number"
                step="0.1"
                min="0"
                value={newMaxBmi}
                onChange={(e) => setNewMaxBmi(e.target.value)}
              />
            </label>
          </div>
        </div>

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
